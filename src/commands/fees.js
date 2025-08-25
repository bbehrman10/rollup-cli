const chalk = require('chalk');
const Table = require('cli-table3');
const { ethers } = require('ethers');
const { RpcClient } = require('../client/rpc');
const { getChainConfig } = require('../config/chains');
const { 
  formatToken,
  formatEth, 
  formatPercentage, 
  getTimeRange, 
  formatNumber 
} = require('../utils/formatting');

class FeesCommand {
  async execute(chainName, options = {}) {
    const config = getChainConfig(chainName);
    const client = new RpcClient(config.rpc, config.l1Rpc);
    const period = options.since || '24h';

    try {
      console.log(chalk.blue(`\nAnalyzing fees for ${config.name} (${period})\n`));

      const timeRange = getTimeRange(period);
      const currentBlock = await client.getLatestBlockNumber();
      
      // Use chain-specific block time for accurate time periods
      const blockCount = this.getBlockRangeForPeriod(period, config);
      const fromBlock = Math.max(0, currentBlock - blockCount);

      console.log(chalk.gray(`Scanning blocks ${formatNumber(fromBlock)} to ${formatNumber(currentBlock)}...`));

      // Use chunked processing to prevent memory crashes
      const l2FeesData = await this.calculateL2FeesChunked(fromBlock, currentBlock, client);
      
      // Display results
      this.displayResults(period, l2FeesData, config);

    } catch (error) {
      console.error(chalk.red('Failed to analyze fees:'), error.message);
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

  async calculateL2FeesChunked(fromBlock, toBlock, client) {
    const totalBlocks = toBlock - fromBlock + 1;
    const chunkSize = this.getOptimalChunkSize(totalBlocks);
    
    let totalBaseFees = BigInt(0);
    let totalPriorityFees = BigInt(0);
    let totalGasUsed = BigInt(0);
    let totalTransactions = 0;
    let processedBlocks = 0;
    
    // Error tracking
    let failedChunks = 0;
    let totalChunks = Math.ceil(totalBlocks / chunkSize);
    let failedBlocksCount = 0;

    console.log(chalk.blue('💰 Processing fees in memory-efficient chunks...'));
    console.log(chalk.gray(`📦 Using chunk size: ${formatNumber(chunkSize)} blocks`));

    // Process blocks in chunks to prevent memory crashes
    for (let chunkStart = fromBlock; chunkStart <= toBlock; chunkStart += chunkSize) {
      const chunkEnd = Math.min(chunkStart + chunkSize - 1, toBlock);
      const chunkBlocks = chunkEnd - chunkStart + 1;
      
      try {
        // Fetch chunk with transaction data
        const chunkNum = Math.floor((chunkStart - fromBlock) / chunkSize) + 1;
        console.log(chalk.gray(`📊 Chunk ${chunkNum}/${totalChunks}: Blocks ${formatNumber(chunkStart)}-${formatNumber(chunkEnd)} (${formatNumber(chunkBlocks)} blocks)`));
        
        const blocks = await client.getBlockRange(chunkStart, chunkEnd, true, false);
        
        // Process chunk immediately and accumulate totals
        const chunkResults = this.processBlockChunkForFees(blocks);
        
        totalBaseFees += chunkResults.baseFees;
        totalPriorityFees += chunkResults.priorityFees;
        totalGasUsed += chunkResults.gasUsed;
        totalTransactions += chunkResults.transactions;
        processedBlocks += chunkResults.blockCount;
        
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
        failedChunks++;
        failedBlocksCount += chunkBlocks;
        console.warn(chalk.yellow(`⚠️ Warning: Failed to process chunk ${chunkStart}-${chunkEnd}: ${error.message}`));
        // Continue with next chunk instead of failing completely
      }
    }

    // Report completion status with accuracy information
    const successRate = ((totalChunks - failedChunks) / totalChunks) * 100;
    console.log(chalk.blue(`\n🎯 Completed processing ${formatNumber(processedBlocks)} blocks in chunks`));
    
    if (failedChunks > 0) {
      console.log(chalk.yellow(`⚠️  Data Accuracy Warning:`));
      console.log(chalk.yellow(`   • ${failedChunks}/${totalChunks} chunks failed (${formatNumber(failedBlocksCount)} blocks missing)`));
      console.log(chalk.yellow(`   • Success rate: ${successRate.toFixed(1)}%`));
      console.log(chalk.yellow(`   • Results may be incomplete - consider retrying or reducing time period`));
    } else {
      console.log(chalk.green(`✅ 100% success rate - all data processed successfully`));
    }
    console.log('');

    const totalL2Fees = totalBaseFees + totalPriorityFees;

    return {
      totalBaseFees,
      totalPriorityFees,
      totalL2Fees,
      totalGasUsed,
      totalTransactions,
      avgFeePerTx: totalTransactions > 0 ? totalL2Fees / BigInt(totalTransactions) : BigInt(0),
      // Add metadata about data quality
      metadata: {
        totalBlocks,
        processedBlocks,
        failedChunks,
        totalChunks,
        successRate: successRate.toFixed(1)
      }
    };
  }

  processBlockChunkForFees(blocks) {
    // Process a single chunk of blocks - extract only fee data we need
    let baseFees = BigInt(0);
    let priorityFees = BigInt(0);
    let gasUsed = BigInt(0);
    let transactions = 0;
    let blockCount = 0;

    for (const block of blocks) {
      if (!block || !block.transactions) continue;

      const blockBaseFee = block.baseFeePerGas || BigInt(0);
      const blockGasUsed = block.gasUsed || BigInt(0);
      
      gasUsed += blockGasUsed;
      transactions += block.transactions.length;
      blockCount++;

      // Calculate base fees (baseFee * gasUsed for the block)
      baseFees += blockBaseFee * blockGasUsed;

      // For priority fees, estimate from transaction data without receipts
      if (block.transactions && Array.isArray(block.transactions)) {
        for (const tx of block.transactions) {
          if (tx && tx.maxPriorityFeePerGas && tx.gasLimit) {
            // Estimate using gasLimit instead of actual gasUsed for speed
            const estimatedPriorityFee = tx.maxPriorityFeePerGas * tx.gasLimit;
            priorityFees += estimatedPriorityFee;
          }
        }
      }
    }

    return {
      baseFees,
      priorityFees,
      gasUsed,
      transactions,
      blockCount
    };
  }

  async calculateL2Fees(blocks, client) {
    let totalBaseFees = BigInt(0);
    let totalPriorityFees = BigInt(0);
    let totalGasUsed = BigInt(0);
    let totalTransactions = 0;

    console.log(chalk.blue('\n💰 Calculating L2 fees from block data...'));

    // Process all blocks at once (they're already fetched efficiently)
    let processedBlocks = 0;

    for (const block of blocks) {
      if (!block || !block.transactions) continue;

      const blockBaseFee = block.baseFeePerGas || BigInt(0);
      const blockGasUsed = block.gasUsed || BigInt(0);
      
      totalGasUsed += blockGasUsed;
      totalTransactions += block.transactions.length;

      // Calculate base fees (baseFee * gasUsed for the block)
      totalBaseFees += blockBaseFee * blockGasUsed;

      // For priority fees, estimate from transaction data without receipts (much faster)
      if (block.transactions && Array.isArray(block.transactions)) {
        for (const tx of block.transactions) {
          if (tx && tx.maxPriorityFeePerGas && tx.gasLimit) {
            // Estimate using gasLimit instead of actual gasUsed for speed
            // This is less accurate but much faster
            const estimatedPriorityFee = tx.maxPriorityFeePerGas * tx.gasLimit;
            totalPriorityFees += estimatedPriorityFee;
          }
        }
      }

      processedBlocks++;
      
      // Show progress every 1000 blocks
      if (processedBlocks % 1000 === 0 || processedBlocks === blocks.length) {
        const progress = Math.floor((processedBlocks / blocks.length) * 100);
        process.stdout.write(`\r⚡ Analyzing fees: ${processedBlocks.toLocaleString()}/${blocks.length.toLocaleString()} blocks (${progress}%)`);
      }
    }
    
    console.log(); // New line after progress

    const totalL2Fees = totalBaseFees + totalPriorityFees;

    return {
      totalBaseFees,
      totalPriorityFees,
      totalL2Fees,
      totalGasUsed,
      totalTransactions,
      avgFeePerTx: totalTransactions > 0 ? totalL2Fees / BigInt(totalTransactions) : BigInt(0)
    };
  }



  displayResults(period, l2Data, config) {
    console.log(chalk.bold.blue(`L2 Fee Analysis Results (${period})\n`));

    const gasToken = config.gasToken?.symbol || 'ETH';

    // Create summary table
    const table = new Table({
      style: { 'padding-left': 1, 'padding-right': 1 },
      colWidths: [25, 30]
    });

    const tableRows = [
      ['Period:', period],
      ['Chain:', config.name],
      ['', '']
    ];

    // Add data quality info if there were failures
    if (l2Data.metadata && l2Data.metadata.failedChunks > 0) {
      tableRows.push(
        ['⚠️  Data Quality:', `${l2Data.metadata.successRate}% complete`],
        ['Missing Blocks:', formatNumber(l2Data.metadata.totalBlocks - l2Data.metadata.processedBlocks)],
        ['', '']
      );
    }

    tableRows.push(
      ['Fees Earned (L2):', formatToken(l2Data.totalL2Fees, gasToken)],
      ['  - Base Fees:', formatToken(l2Data.totalBaseFees, gasToken)],
      ['  - Priority Fees:', formatToken(l2Data.totalPriorityFees, gasToken)],
      ['', ''],
      ['Transaction Metrics:', ''],
      ['Total Transactions:', formatNumber(l2Data.totalTransactions)],
      ['Total Gas Used:', formatNumber(l2Data.totalGasUsed)],
      ['Average Fee per TX:', formatToken(l2Data.avgFeePerTx, gasToken)],
      ['Average Gas per TX:', l2Data.totalTransactions > 0 ? formatNumber(Number(l2Data.totalGasUsed) / l2Data.totalTransactions) : '0']
    );

    table.push(...tableRows);
    console.log(table.toString());

    // Fee insights
    console.log(chalk.blue('\n💡 Fee Insights:'));
    
    const baseFeePercentage = l2Data.totalL2Fees > 0 
      ? (Number(l2Data.totalBaseFees) / Number(l2Data.totalL2Fees)) * 100 
      : 0;
    const priorityFeePercentage = 100 - baseFeePercentage;

    console.log(`• Base fees: ${baseFeePercentage.toFixed(1)}% of total revenue`);
    console.log(`• Priority fees: ${priorityFeePercentage.toFixed(1)}% of total revenue`);
    
    if (l2Data.totalTransactions > 0) {
      const avgGasPerTx = Number(l2Data.totalGasUsed) / l2Data.totalTransactions;
      console.log(`• Average gas per transaction: ${formatNumber(avgGasPerTx)}`);
    }

    console.log(chalk.gray('\nNote: DA/L1 cost analysis available in future versions\n'));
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

module.exports = { FeesCommand };
