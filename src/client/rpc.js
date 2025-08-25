const { ethers } = require('ethers');
const axios = require('axios');

class RpcClient {
  constructor(rpcUrl, l1RpcUrl = null) {
    this.provider = new ethers.JsonRpcProvider(rpcUrl);
    this.l1Provider = l1RpcUrl ? new ethers.JsonRpcProvider(l1RpcUrl) : null;
    this.rpcUrl = rpcUrl;
    this.l1RpcUrl = l1RpcUrl;
  }

  // Basic block operations
  async getLatestBlockNumber() {
    return await this.provider.getBlockNumber();
  }

  async getBlock(blockNumber = 'latest', includeTxs = false) {
    if (blockNumber === 'latest' || blockNumber === 'safe' || blockNumber === 'finalized') {
      return await this.provider.getBlock(blockNumber, includeTxs);
    }
    return await this.provider.getBlock(parseInt(blockNumber), includeTxs);
  }

  async getBlockReceipts(blockNumber) {
    try {
      const response = await axios.post(this.rpcUrl, {
        jsonrpc: '2.0',
        method: 'eth_getBlockReceipts',
        params: [typeof blockNumber === 'string' ? blockNumber : `0x${blockNumber.toString(16)}`],
        id: 1
      });
      return response.data.result;
    } catch (error) {
      // Fallback to individual receipt fetching if batch not supported
      const block = await this.getBlock(blockNumber, true);
      if (!block || !block.transactions) return [];
      
      const receipts = [];
      for (const tx of block.transactions) {
        try {
          const receipt = await this.provider.getTransactionReceipt(tx.hash);
          receipts.push(receipt);
        } catch (e) {
          console.warn(`Failed to get receipt for tx ${tx.hash}:`, e.message);
        }
      }
      return receipts;
    }
  }

  async getBalance(address, blockNumber = 'latest') {
    return await this.provider.getBalance(address, blockNumber);
  }

  async getFeeHistory(blockCount, newestBlock = 'latest', rewardPercentiles = []) {
    try {
      const response = await axios.post(this.rpcUrl, {
        jsonrpc: '2.0',
        method: 'eth_feeHistory',
        params: [
          `0x${blockCount.toString(16)}`,
          newestBlock,
          rewardPercentiles
        ],
        id: 1
      });
      return response.data.result;
    } catch (error) {
      throw new Error(`Failed to get fee history: ${error.message}`);
    }
  }

  async getLogs(filter) {
    return await this.provider.getLogs(filter);
  }

  // L1 operations (if L1 provider available)
  async getL1Block(blockNumber = 'latest') {
    if (!this.l1Provider) {
      throw new Error('L1 provider not configured');
    }
    return await this.l1Provider.getBlock(blockNumber);
  }

  async getL1GasPrice() {
    if (!this.l1Provider) {
      throw new Error('L1 provider not configured');
    }
    return await this.l1Provider.getFeeData();
  }

  // L1 log operations
  async getL1Logs(filter) {
    if (!this.l1Provider) {
      throw new Error('L1 provider not configured');
    }
    return await this.l1Provider.getLogs(filter);
  }

  async getL1LatestBlockNumber() {
    if (!this.l1Provider) {
      throw new Error('L1 provider not configured');
    }
    return await this.l1Provider.getBlockNumber();
  }

  // Utility methods
  async getBlockRange(fromBlock, toBlock, includeTxs = false, showProgress = false) {
    const totalBlocks = toBlock - fromBlock + 1;
    const batchSize = this.getOptimalBatchSize(includeTxs, totalBlocks);
    const totalBatches = Math.ceil(totalBlocks / batchSize);
    const blocks = [];
    
    if (showProgress) {
      console.log(`📊 Fetching ${totalBlocks.toLocaleString()} blocks in ${totalBatches} batches (${batchSize} blocks/request)...`);
    }
    
    for (let i = fromBlock; i <= toBlock; i += batchSize) {
      const batchEnd = Math.min(i + batchSize - 1, toBlock);
      const currentBatch = Math.floor((i - fromBlock) / batchSize) + 1;
      
      if (showProgress) {
        const progress = Math.round((currentBatch / totalBatches) * 100);
        process.stdout.write(`\r⏳ Batch ${currentBatch}/${totalBatches} (${progress}%) - Blocks ${i.toLocaleString()}-${batchEnd.toLocaleString()}...`);
      }
      
      try {
        // Use JSON-RPC batch request (200 blocks in 1 HTTP call)
        const batchBlocks = await this.getBlocksBatch(i, batchEnd, includeTxs);
        blocks.push(...batchBlocks);
      } catch (error) {
        if (showProgress) {
          console.log(`\n⚠️  Batch ${currentBatch} failed: ${error.message}`);
        }
        // Continue with remaining batches
      }
    }
    
    if (showProgress) {
      console.log(`\n✅ Successfully fetched ${blocks.length.toLocaleString()}/${totalBlocks.toLocaleString()} blocks`);
    }
    
    return blocks;
  }

  // JSON-RPC batch request - multiple eth_getBlockByNumber in single HTTP call
  async getBlocksBatch(fromBlock, toBlock, includeTxs = false) {
    try {
      const requests = [];
      
      // Build batch request payload
      for (let blockNum = fromBlock; blockNum <= toBlock; blockNum++) {
        requests.push({
          jsonrpc: '2.0',
          method: 'eth_getBlockByNumber',
          params: [`0x${blockNum.toString(16)}`, includeTxs],
          id: blockNum
        });
      }

      // Single HTTP request with all block requests
      const response = await axios.post(this.rpcUrl, requests, {
        timeout: 30000, // 30 second timeout for large batches
        headers: {
          'Content-Type': 'application/json'
        }
      });
      
      // Handle batch response
      const blocks = [];
      if (Array.isArray(response.data)) {
        for (const result of response.data) {
          if (result.result && !result.error) {
            // Convert response to ethers-compatible format
            const rawBlock = result.result;
            const transactions = rawBlock.transactions || [];
            
            // Process transactions properly (they might be hashes or full objects)
            const processedTransactions = transactions.map(tx => {
              if (typeof tx === 'string') {
                // Just a hash, return as-is
                return tx;
              } else if (tx && typeof tx === 'object') {
                // Full transaction object, ensure proper format
                return {
                  hash: tx.hash,
                  from: tx.from,
                  to: tx.to,
                  value: tx.value ? BigInt(tx.value) : BigInt(0),
                  gasPrice: tx.gasPrice ? BigInt(tx.gasPrice) : null,
                  maxFeePerGas: tx.maxFeePerGas ? BigInt(tx.maxFeePerGas) : null,
                  maxPriorityFeePerGas: tx.maxPriorityFeePerGas ? BigInt(tx.maxPriorityFeePerGas) : null,
                  gasLimit: tx.gas ? BigInt(tx.gas) : BigInt(0),
                  data: tx.input || tx.data || '0x', // Transaction data/input
                  nonce: parseInt(tx.nonce, 16),
                  type: tx.type ? parseInt(tx.type, 16) : 0
                };
              }
              return tx;
            });

            const block = {
              number: parseInt(rawBlock.number, 16),
              timestamp: parseInt(rawBlock.timestamp, 16),
              gasUsed: BigInt(rawBlock.gasUsed || '0x0'),
              gasLimit: BigInt(rawBlock.gasLimit || '0x0'),
              baseFeePerGas: rawBlock.baseFeePerGas ? BigInt(rawBlock.baseFeePerGas) : null,
              transactions: processedTransactions,
              hash: rawBlock.hash,
              parentHash: rawBlock.parentHash
            };
            blocks.push(block);
          }
        }
      }
      
      return blocks.sort((a, b) => a.number - b.number); // Ensure correct order
    } catch (error) {
      console.warn(`❌ Batch request failed (blocks ${fromBlock}-${toBlock}): ${error.message}`);
      
      // Fallback to individual requests if batch fails
      console.log('🔄 Falling back to individual requests...');
      return await this.getBlockRangeFallback(fromBlock, toBlock, includeTxs);
    }
  }

  // Fallback method for individual block requests
  async getBlockRangeFallback(fromBlock, toBlock, includeTxs = false) {
    const blocks = [];
    const batchSize = 10; // Smaller concurrent batches for fallback
    
    for (let i = fromBlock; i <= toBlock; i += batchSize) {
      const batchEnd = Math.min(i + batchSize - 1, toBlock);
      const batchPromises = [];
      
      for (let blockNum = i; blockNum <= batchEnd; blockNum++) {
        batchPromises.push(this.getBlock(blockNum, includeTxs));
      }
      
      const batchBlocks = await Promise.allSettled(batchPromises);
      for (const result of batchBlocks) {
        if (result.status === 'fulfilled' && result.value) {
          blocks.push(result.value);
        }
      }
    }
    
    return blocks;
  }

  async getRecentBlocks(count = 100, includeTxs = false, showProgress = false) {
    const latestBlock = await this.getLatestBlockNumber();
    const fromBlock = Math.max(0, latestBlock - count + 1);
    return await this.getBlockRange(fromBlock, latestBlock, includeTxs, showProgress);
  }

  // Contract interaction helpers
  async callContract(contractAddress, data, blockNumber = 'latest') {
    try {
      const response = await axios.post(this.rpcUrl, {
        jsonrpc: '2.0',
        method: 'eth_call',
        params: [
          {
            to: contractAddress,
            data: data
          },
          typeof blockNumber === 'string' ? blockNumber : `0x${blockNumber.toString(16)}`
        ],
        id: 1
      });
      return response.data.result;
    } catch (error) {
      throw new Error(`Contract call failed: ${error.message}`);
    }
  }

  // Helper to estimate L1 data costs
  estimateL1DataCost(txData, l1BaseFee) {
    // Rough estimation: calldata cost is 16 gas per non-zero byte, 4 gas per zero byte
    const dataBytes = ethers.getBytes(txData);
    let calldataGas = 0;
    
    for (const byte of dataBytes) {
      calldataGas += byte === 0 ? 4 : 16;
    }
    
    // Add fixed overhead (varies by rollup type, this is a rough estimate)
    const overhead = 2100; // Base transaction cost
    const totalGas = calldataGas + overhead;
    
    return BigInt(totalGas) * l1BaseFee;
  }

  // Arbitrum-specific fee account discovery
  async getArbitrumFeeAccounts() {
    const arbOwnerAddress = '0x000000000000000000000000000000000000006b';
    const results = {};

    try {
      // getInfraFeeAccount() -> returns address
      const infraFeeAccountData = ethers.id('getInfraFeeAccount()').slice(0, 10);
      const infraResult = await this.callContract(arbOwnerAddress, infraFeeAccountData);
      if (infraResult && infraResult !== '0x' && infraResult.length >= 42) {
        // Decode address from bytes32 - take last 20 bytes (40 hex chars)
        results.infraFeeAccount = '0x' + infraResult.slice(-40);
      }
    } catch (error) {
      console.warn('Could not get infraFeeAccount:', error.message);
    }

    try {
      // getNetworkFeeAccount() -> returns address  
      const networkFeeAccountData = ethers.id('getNetworkFeeAccount()').slice(0, 10);
      const networkResult = await this.callContract(arbOwnerAddress, networkFeeAccountData);
      if (networkResult && networkResult !== '0x' && networkResult.length >= 42) {
        // Decode address from bytes32 - take last 20 bytes (40 hex chars)
        results.networkFeeAccount = '0x' + networkResult.slice(-40);
      }
    } catch (error) {
      console.warn('Could not get networkFeeAccount:', error.message);
    }

    return results;
  }

  // Get L1 pricing data for Arbitrum chains
  async getArbitrumL1PricingData() {
    const arbGasInfoAddress = '0x000000000000000000000000000000000000006C';
    const results = {};

    try {
      // getL1BaseFeeEstimate() -> returns uint256
      const l1BaseFeeData = ethers.id('getL1BaseFeeEstimate()').slice(0, 10);
      const l1BaseFeeResult = await this.callContract(arbGasInfoAddress, l1BaseFeeData);
      if (l1BaseFeeResult && l1BaseFeeResult !== '0x') {
        results.l1BaseFee = BigInt(l1BaseFeeResult);
      }
    } catch (error) {
      console.warn('Could not get L1 base fee estimate:', error.message);
    }

    try {
      // getCurrentTxL1GasFees() -> returns uint256
      const currentL1GasData = ethers.id('getCurrentTxL1GasFees()').slice(0, 10);
      const currentL1GasResult = await this.callContract(arbGasInfoAddress, currentL1GasData);
      if (currentL1GasResult && currentL1GasResult !== '0x') {
        results.currentL1GasFees = BigInt(currentL1GasResult);
      }
    } catch (error) {
      console.warn('Could not get current L1 gas fees:', error.message);
    }

    return results;
  }

  // Memory optimization - smart batch sizing based on data complexity
  getOptimalBatchSize(includeTxs, totalBlocks) {
    if (includeTxs) {
      // Smaller batches for transaction data to prevent memory crashes
      if (totalBlocks > 50000) return 30;      // Large: very small batches
      if (totalBlocks > 10000) return 50;      // Medium: small batches
      return 75;                               // Small: moderate batches
    } else {
      // Larger batches for simple block data (no transaction details)
      return 200; // Keep existing size for simple queries
    }
  }
}

module.exports = { RpcClient };
