const chalk = require('chalk');
const Table = require('cli-table3');
const { RpcClient } = require('../client/rpc');
const { getChainConfig } = require('../config/chains');
const { 
  formatNumber, 
  formatPercentage, 
  formatAddress,
  calculateTPS,
  calculateEmptyBlockPercentage,
  getTimeRange 
} = require('../utils/formatting');

class StatsCommand {
  async execute(chainName, options = {}) {
    const config = getChainConfig(chainName);
    const client = new RpcClient(config.rpc, config.l1Rpc);
    const period = options.since || '24h';

    try {
      console.log(chalk.blue(`\nChain Statistics for ${config.name} (${period})\n`));

      const timeRange = getTimeRange(period);
      const currentBlock = await client.getLatestBlockNumber();
      
      // Use chain-specific block time for accurate time periods
      const blockCount = this.getBlockRangeForPeriod(period, config);
      const fromBlock = Math.max(0, currentBlock - blockCount);

      console.log(chalk.gray(`Analyzing blocks ${formatNumber(fromBlock)} to ${formatNumber(currentBlock)}...`));

      // Use chunked processing to prevent memory crashes
      const statsData = await this.calculateStatsChunked(fromBlock, currentBlock, client);
      
      this.displayResults(period, statsData);

    } catch (error) {
      console.error(chalk.red('Failed to calculate stats:'), error.message);
    }
  }

  getBlockRangeForPeriod(period, config) {
    // Parse period to seconds
    const timeMap = { 'h': 3600, 'd': 86400, 'w': 604800 };
    const match = period.match(/^(\d+)([hdw])$/);
    const seconds = match ? parseInt(match[1]) * timeMap[match[2]] : 86400; // Default 24h
    
    // Use chain-specific block time
    const blockTime = config.blockTime || 2; // Default to 2s if not specified
    const calculatedBlocks = Math.floor(seconds / blockTime);
    
    // Apply safety cap to prevent memory issues
    const maxBlocks = 500000; // ~2 weeks at 2s blocks
    const finalBlocks = Math.min(calculatedBlocks, maxBlocks);
    
    console.log(chalk.gray(`📊 Period: ${period} (${seconds}s) / Block time: ${blockTime}s = ${finalBlocks.toLocaleString()} blocks`));
    
    return finalBlocks;
  }

  getOptimalChunkSize(totalBlocks) {
    // Dynamic chunk sizing based on total blocks to prevent memory issues
    if (totalBlocks <= 5000) return 2000;      // Small: 2k chunks
    if (totalBlocks <= 60000) return 3000;     // Medium: 3k chunks  
    if (totalBlocks <= 300000) return 4000;    // Large: 4k chunks
    return 5000;                               // Very large: 5k chunks
  }

  async calculateStatsChunked(fromBlock, toBlock, client) {
    const totalBlocks = toBlock - fromBlock + 1;
    const chunkSize = this.getOptimalChunkSize(totalBlocks);
    
    let totalTransactions = 0;
    let totalGasUsed = BigInt(0);
    let processedBlocks = 0;
    let emptyBlocks = 0;
    let firstTimestamp = null;
    let lastTimestamp = null;
    let maxGasUsed = 0;
    
    const contractInteractions = new Map();

    console.log(chalk.blue('📊 Processing stats in memory-efficient chunks...'));
    console.log(chalk.gray(`📦 Using chunk size: ${formatNumber(chunkSize)} blocks`));

    // Process blocks in chunks to prevent memory crashes
    for (let chunkStart = fromBlock; chunkStart <= toBlock; chunkStart += chunkSize) {
      const chunkEnd = Math.min(chunkStart + chunkSize - 1, toBlock);
      const chunkBlocks = chunkEnd - chunkStart + 1;
      
      try {
        // Fetch chunk with transaction data
        const chunkNum = Math.floor((chunkStart - fromBlock) / chunkSize) + 1;
        const totalChunks = Math.ceil(totalBlocks / chunkSize);
        console.log(chalk.gray(`📊 Chunk ${chunkNum}/${totalChunks}: Blocks ${formatNumber(chunkStart)}-${formatNumber(chunkEnd)} (${formatNumber(chunkBlocks)} blocks)`));
        
        const blocks = await client.getBlockRange(chunkStart, chunkEnd, true, false);
        
        // Process chunk immediately and accumulate totals
        const chunkResults = this.processBlockChunkForStats(blocks);
        
        totalTransactions += chunkResults.transactions;
        totalGasUsed += chunkResults.gasUsed;
        processedBlocks += chunkResults.blockCount;
        emptyBlocks += chunkResults.emptyBlocks;
        
        // Track max gas usage
        if (chunkResults.maxGasUsed > maxGasUsed) {
          maxGasUsed = chunkResults.maxGasUsed;
        }
        
        // Track time span
        if (chunkResults.firstTimestamp && (!firstTimestamp || chunkResults.firstTimestamp < firstTimestamp)) {
          firstTimestamp = chunkResults.firstTimestamp;
        }
        if (chunkResults.lastTimestamp && (!lastTimestamp || chunkResults.lastTimestamp > lastTimestamp)) {
          lastTimestamp = chunkResults.lastTimestamp;
        }
        
        // Merge contract interactions
        for (const [address, count] of chunkResults.contractInteractions.entries()) {
          contractInteractions.set(address, (contractInteractions.get(address) || 0) + count);
        }
        
        // Show progress
        const progress = Math.floor((processedBlocks / totalBlocks) * 100);
        console.log(chalk.green(`✅ Processed chunk: +${formatNumber(chunkResults.transactions)} txs, +${formatNumber(chunkResults.blockCount)} blocks (${progress}% total)`));
        
        // Allow garbage collection between chunks
        this.triggerGarbageCollection();
        
        // Rate limiting: small delay between chunks to respect node limits
        if (chunkStart + chunkSize <= toBlock) {
          await new Promise(resolve => setTimeout(resolve, 200)); // 200ms delay
        }
        
      } catch (error) {
        console.warn(chalk.yellow(`⚠️ Warning: Failed to process chunk ${chunkStart}-${chunkEnd}: ${error.message}`));
        // Continue with next chunk instead of failing completely
      }
    }

    console.log(chalk.blue(`\n🎯 Completed processing ${formatNumber(processedBlocks)} blocks in chunks\n`));

    // Calculate final statistics
    const timeSpan = firstTimestamp && lastTimestamp ? lastTimestamp - firstTimestamp : processedBlocks * 2;
    const tps = timeSpan > 0 ? totalTransactions / timeSpan : 0;
    const emptyBlockPercentage = processedBlocks > 0 ? (emptyBlocks / processedBlocks) * 100 : 0;

    // Get top contracts by transaction count
    const topContracts = Array.from(contractInteractions.entries())
      .sort((a, b) => b[1] - a[1]) // Sort by transaction count (descending)
      .slice(0, 5)
      .map(([address, txCount]) => ({
        address: formatAddress(address),
        txCount,
        percentage: totalTransactions > 0 ? ((txCount / totalTransactions) * 100).toFixed(1) + '%' : '0%'
      }));

    // Gas usage statistics
    const avgGasPerBlock = processedBlocks > 0 ? Number(totalGasUsed) / processedBlocks : 0;
    const avgGasPerTx = totalTransactions > 0 ? Number(totalGasUsed) / totalTransactions : 0;

    return {
      totalBlocks: processedBlocks,
      totalTransactions,
      tps,
      emptyBlockPercentage,
      topContracts,
      gasUsageStats: {
        totalGasUsed: Number(totalGasUsed),
        avgGasPerBlock,
        avgGasPerTx,
        maxGasUsed
      },
      error: null
    };
  }

  processBlockChunkForStats(blocks) {
    // Process a single chunk of blocks - extract stats data we need
    let transactions = 0;
    let gasUsed = BigInt(0);
    let blockCount = 0;
    let emptyBlocks = 0;
    let maxGasUsed = 0;
    let firstTimestamp = null;
    let lastTimestamp = null;
    
    const contractInteractions = new Map();

    for (const block of blocks) {
      if (!block) continue;

      blockCount++;
      const blockGasUsed = Number(block.gasUsed || 0);
      gasUsed += BigInt(blockGasUsed);
      
      // Track max gas usage
      if (blockGasUsed > maxGasUsed) {
        maxGasUsed = blockGasUsed;
      }
      
      // Track timestamps for TPS calculation
      if (block.timestamp) {
        if (!firstTimestamp || block.timestamp < firstTimestamp) {
          firstTimestamp = block.timestamp;
        }
        if (!lastTimestamp || block.timestamp > lastTimestamp) {
          lastTimestamp = block.timestamp;
        }
      }
      
      // Check if block is empty
      if (!block.transactions || block.transactions.length === 0) {
        emptyBlocks++;
      } else {
        transactions += block.transactions.length;
        
        // Track contract interactions (count by 'to' address)
        block.transactions.forEach(tx => {
          if (tx && tx.to) {
            const address = tx.to;
            contractInteractions.set(address, (contractInteractions.get(address) || 0) + 1);
          }
        });
      }
    }

    return {
      transactions,
      gasUsed,
      blockCount,
      emptyBlocks,
      maxGasUsed,
      firstTimestamp,
      lastTimestamp,
      contractInteractions
    };
  }

  async calculateStats(blocks, client) {
    if (!blocks || blocks.length === 0) {
      return {
        totalBlocks: 0,
        totalTransactions: 0,
        tps: 0,
        emptyBlockPercentage: 0,
        topContracts: [],
        gasUsageStats: {},
        error: 'No blocks found'
      };
    }

    console.log(chalk.gray('Analyzing block-level statistics...'));

    let totalTransactions = 0;
    let totalGasUsed = BigInt(0);
    const contractInteractions = new Map();

    // Process all blocks for basic statistics
    blocks.forEach((block, i) => {
      if (block && block.transactions) {
        totalTransactions += block.transactions.length;
        totalGasUsed += block.gasUsed || BigInt(0);

        // Track contract interactions (count by 'to' address)
        block.transactions.forEach(tx => {
          if (tx && tx.to) {
            const address = tx.to;
            contractInteractions.set(address, (contractInteractions.get(address) || 0) + 1);
          }
        });
      }

      // Show progress
      if (i % 50 === 0 || i === blocks.length - 1) {
        const progress = Math.floor(((i + 1) / blocks.length) * 100);
        process.stdout.write(`\r${chalk.gray(`Progress: ${progress}%`)}`);
      }
    });

    console.log(); // New line after progress

    // Calculate TPS based on time span
    const timeSpan = blocks.length > 1 ? 
      blocks[blocks.length - 1].timestamp - blocks[0].timestamp : 
      blocks.length * 2; // Simple 2s fallback estimate
    const tps = timeSpan > 0 ? totalTransactions / timeSpan : 0;

    // Calculate empty block percentage
    const emptyBlocks = blocks.filter(block => 
      !block.transactions || block.transactions.length === 0
    ).length;
    const emptyBlockPercentage = blocks.length > 0 ? (emptyBlocks / blocks.length) * 100 : 0;

    // Get top contracts by transaction count
    const topContracts = Array.from(contractInteractions.entries())
      .sort((a, b) => b[1] - a[1]) // Sort by transaction count (descending)
      .slice(0, 5)
      .map(([address, txCount]) => ({
        address: formatAddress(address),
        txCount,
        percentage: totalTransactions > 0 ? ((txCount / totalTransactions) * 100).toFixed(1) + '%' : '0%'
      }));

    // Gas usage statistics
    const avgGasPerBlock = blocks.length > 0 ? Number(totalGasUsed) / blocks.length : 0;
    const avgGasPerTx = totalTransactions > 0 ? Number(totalGasUsed) / totalTransactions : 0;
    
    // Calculate max gas usage
    const maxGasUsed = blocks.reduce((max, block) => {
      const blockGas = Number(block.gasUsed || 0);
      return blockGas > max ? blockGas : max;
    }, 0);

    return {
      totalBlocks: blocks.length,
      totalTransactions,
      tps,
      emptyBlockPercentage,
      topContracts,
      gasUsageStats: {
        totalGasUsed: Number(totalGasUsed),
        avgGasPerBlock,
        avgGasPerTx,
        maxGasUsed
      },
      error: null
    };
  }

  getTopContracts(contractGasUsage, contractTxCounts) {
    const contractStats = [];
    
    for (const [address, gasUsed] of contractGasUsage.entries()) {
      const txCount = contractTxCounts.get(address) || 0;
      contractStats.push({
        address,
        gasUsed,
        txCount,
        avgGasPerTx: txCount > 0 ? gasUsed / BigInt(txCount) : BigInt(0)
      });
    }

    // Sort by gas usage and take top 10
    return contractStats
      .sort((a, b) => b.gasUsed > a.gasUsed ? 1 : -1)
      .slice(0, 10);
  }

  calculateGasUsageStats(blocks, totalGasUsed) {
    if (!blocks || blocks.length === 0) {
      return {
        avgGasPerBlock: 0,
        maxGasPerBlock: 0,
        minGasPerBlock: 0,
        totalGasUsed: 0
      };
    }

    let maxGasUsed = BigInt(0);
    let minGasUsed = BigInt(Number.MAX_SAFE_INTEGER);

    for (const block of blocks) {
      if (!block) continue;
      
      const gasUsed = block.gasUsed || BigInt(0);
      
      if (gasUsed > maxGasUsed) {
        maxGasUsed = gasUsed;
      }
      if (gasUsed < minGasUsed) {
        minGasUsed = gasUsed;
      }
    }

    const avgGasPerBlock = blocks.length > 0 ? totalGasUsed / BigInt(blocks.length) : BigInt(0);

    return {
      avgGasPerBlock: Number(avgGasPerBlock),
      maxGasPerBlock: Number(maxGasUsed),
      minGasPerBlock: Number(minGasUsed),
      totalGasUsed: Number(totalGasUsed)
    };
  }

  displayResults(period, statsData) {
    console.log(chalk.bold.blue(`Chain Statistics (${period})\n`));

    if (statsData.error) {
      console.log(chalk.red(`Error: ${statsData.error}\n`));
      return;
    }

    // Main statistics table
    const mainTable = new Table({
      style: { 'padding-left': 1, 'padding-right': 1 },
      colWidths: [25, 25]
    });

    mainTable.push(
      ['TPS (avg):', statsData.tps.toFixed(2)],
      ['Total Blocks:', formatNumber(statsData.totalBlocks)],
      ['Total TXs:', formatNumber(statsData.totalTransactions)],
      ['Empty Block %:', formatPercentage(statsData.emptyBlockPercentage / 100)],
      ['Total Gas Used:', formatNumber(statsData.gasUsageStats.totalGasUsed)],
      ['Avg Gas per TX:', formatNumber(statsData.gasUsageStats.avgGasPerTx)]
    );

    console.log(mainTable.toString());

    // Gas usage statistics
    console.log(chalk.bold('\nGas Usage Statistics:\n'));
    
    const gasTable = new Table({
      style: { 'padding-left': 1, 'padding-right': 1 },
      colWidths: [25, 25]
    });

    gasTable.push(
      ['Avg Gas / Block:', formatNumber(statsData.gasUsageStats.avgGasPerBlock)],
      ['Max Gas / Block:', formatNumber(statsData.gasUsageStats.maxGasUsed)],
      ['Avg Gas / TX:', formatNumber(statsData.gasUsageStats.avgGasPerTx)]
    );

    console.log(gasTable.toString());

    // Top contracts by gas usage
    if (statsData.topContracts && statsData.topContracts.length > 0) {
      console.log(chalk.bold('\nTop Contracts by Transaction Count:\n'));
      
      const contractTable = new Table({
        head: ['Rank', 'Contract Address', 'TX Count', 'Percentage'],
        style: { 'padding-left': 1, 'padding-right': 1 },
        colWidths: [6, 25, 12, 12]
      });

      statsData.topContracts.forEach((contract, index) => {
        contractTable.push([
          `#${index + 1}`,
          contract.address,
          formatNumber(contract.txCount),
          contract.percentage
        ]);
      });

      console.log(contractTable.toString());
    }

    // Transaction analysis
    console.log(chalk.bold('\nTransaction Analysis:\n'));
    
    const txTable = new Table({
      style: { 'padding-left': 1, 'padding-right': 1 },
      colWidths: [25, 25]
    });

    const avgTxPerBlock = statsData.totalBlocks > 0 
      ? (statsData.totalTransactions / statsData.totalBlocks).toFixed(2)
      : '0.00';

    txTable.push(
      ['Avg TX / Block:', avgTxPerBlock],
      ['TPS (calculated):', statsData.tps.toFixed(4)],
      ['Non-empty blocks:', `${statsData.totalBlocks - Math.floor(statsData.emptyBlockPercentage * statsData.totalBlocks / 100)}`]
    );

    console.log(txTable.toString());

    console.log('\n');
  }

  // Memory management helper
  triggerGarbageCollection() {
    if (global.gc) {
      // Node.js started with --expose-gc flag
      global.gc();
    } else {
      // Fallback: Clear local variables and let natural GC take over
      // Force some memory pressure to encourage garbage collection
      const dummy = new Array(1000).fill(null);
      dummy.length = 0;
      
      // Small delay to allow GC to potentially run
      setTimeout(() => {}, 0);
    }
  }
}

module.exports = { StatsCommand };
