const chalk = require('chalk');
const Table = require('cli-table3');
const { ethers } = require('ethers');
const { RpcClient } = require('../client/rpc');
const { getChainConfig } = require('../config/chains');
const { 
  formatNumber, 
  formatDuration, 
  formatAlert 
} = require('../utils/formatting');

class BridgeCommand {
  async execute(chainName, options = {}) {
    const config = getChainConfig(chainName);
    const client = new RpcClient(config.rpc, config.l1Rpc);

    try {
      console.log(chalk.blue(`\nBridge Status for ${config.name}\n`));

      const bridgeData = await this.getBridgeData(client, config);
      const alerts = this.generateBridgeAlerts(bridgeData, config);
      
      this.displayResults(bridgeData, alerts);

    } catch (error) {
      console.error(chalk.red('Failed to fetch bridge data:'), error.message);
    }
  }

  async getBridgeData(client, config) {
    // Use parent chain block numbers for parent chain contract queries
    const currentBlock = await client.getL1LatestBlockNumber();
    const blockRange = this.getParentChainBlockRange('24h', config); // Default 24h lookback
    const fromBlock = Math.max(0, currentBlock - blockRange);
    
    let bridgeData = {
      inboxMessages: 0,
      outboxMessages: 0,
      pendingMessages: [],
      avgFinalizationTime: 0,
      oldestPendingAge: 0,
      error: null
    };

    try {
      // Support only OP Stack and Arbitrum
      if (config.stack === 'arbitrum') {
        bridgeData = await this.getArbitrumBridgeData(client, config, fromBlock, currentBlock);
      } else if (config.stack === 'op-stack') {
        bridgeData = await this.getOptimismBridgeData(client, config, fromBlock, currentBlock);
      } else {
        bridgeData.error = `Bridge monitoring not supported for ${config.stack} stack`;
      }
    } catch (error) {
      bridgeData.error = error.message;
      
      // Add helpful context for custom chains
      if (config.isCustom) {
        bridgeData.error += '. Custom chains require specific bridge contract addresses.';
      }
    }

    return bridgeData;
  }

  getParentChainBlockRange(period, config) {
    // Parse period to seconds
    const timeMap = { 'h': 3600, 'd': 86400, 'w': 604800 };
    const match = period.match(/^(\d+)([hdw])$/);
    const seconds = match ? parseInt(match[1]) * timeMap[match[2]] : 86400; // Default 24h
    
    // Determine parent chain block time based on l1Rpc URL (includes testnet support)
    let parentBlockTime = 12; // Default to Ethereum (12s)
    
    if (config.l1Rpc?.includes('base')) {
      // Base mainnet and Base Sepolia both have ~2s blocks
      parentBlockTime = 2;
    } else if (config.l1Rpc?.includes('eth-mainnet') || config.l1Rpc?.includes('eth-sepolia')) {
      // Ethereum mainnet and Sepolia both have ~12s blocks
      parentBlockTime = 12;
    } else if (config.l1Rpc?.includes('polygon')) {
      // Polygon mainnet and testnets have ~2s blocks
      parentBlockTime = 2;
    }
    
    const calculatedBlocks = Math.floor(seconds / parentBlockTime);
    
    // Apply safety cap for bridge queries (smaller than main chain analysis)
    const maxBlocks = 50000; // ~1 week at 12s blocks
    const finalBlocks = Math.min(calculatedBlocks, maxBlocks);
    
    console.log(chalk.gray(`🌉 Bridge analysis: ${period} (${seconds}s) / Parent chain: ${parentBlockTime}s = ${finalBlocks.toLocaleString()} blocks`));
    
    return finalBlocks;
  }

  async getArbitrumBridgeData(client, config, fromBlock, currentBlock) {
    const inboxAddress = config.contracts.inbox;
    const outboxAddress = config.contracts.outbox;

    if (!inboxAddress || !outboxAddress) {
      throw new Error('Inbox/Outbox addresses not configured');
    }

    // Try to find inbox events using multiple approaches
    const inboxLogs = await this.findArbitrumEvents(
      client, 
      inboxAddress, 
      'inbox',
      config,
      fromBlock
    );

    // Try to find outbox events using multiple approaches  
    const outboxLogs = await this.findArbitrumEvents(
      client,
      outboxAddress,
      'outbox', 
      config,
      fromBlock
    );

    // Calculate finalization times and pending messages
    const currentTime = Math.floor(Date.now() / 1000);
    const pendingMessages = [];
    let totalFinalizationTime = 0;
    let finalizedCount = 0;

    // For simplicity, we'll estimate pending messages based on recent outbox events
    // In practice, you'd need to track the full lifecycle of each message
    for (const log of outboxLogs.slice(-50)) { // Check last 50 outbox messages
      try {
        const block = await client.getL1Block(log.blockNumber);
        const messageAge = currentTime - Number(block.timestamp);
        
        // Assume messages older than 7 days are finalized, others are pending
        if (messageAge < 604800) { // 7 days
          pendingMessages.push({
            age: messageAge,
            blockNumber: log.blockNumber,
            txHash: log.transactionHash
          });
        } else {
          totalFinalizationTime += messageAge;
          finalizedCount++;
        }
      } catch (error) {
        // Skip this message if we can't get block data
        continue;
      }
    }

    const avgFinalizationTime = finalizedCount > 0 ? totalFinalizationTime / finalizedCount : 0;
    const oldestPendingAge = pendingMessages.length > 0 
      ? Math.max(...pendingMessages.map(m => m.age)) 
      : 0;

    return {
      inboxMessages: inboxLogs.length,
      outboxMessages: outboxLogs.length,
      pendingMessages,
      avgFinalizationTime,
      oldestPendingAge,
      error: null
    };
  }

  async findArbitrumEvents(client, contractAddress, eventType, config, fromBlock) {
    const fromBlockHex = `0x${fromBlock.toString(16)}`;
    
    // Strategy 1: Try chain-specific custom events (if configured)
    if (config.contracts.customEvents?.[eventType]) {
      console.log(chalk.gray(`🔍 Trying chain-specific ${eventType} events...`));
      try {
        const customLogs = await client.getL1Logs({
          address: contractAddress,
          topics: [config.contracts.customEvents[eventType]],
          fromBlock: fromBlockHex,
          toBlock: 'latest'
        });
        if (customLogs.length > 0) {
          console.log(chalk.green(`✅ Found ${customLogs.length} ${eventType} events using chain-specific signature`));
          return customLogs;
        }
      } catch (error) {
        console.log(chalk.yellow(`⚠️ Chain-specific ${eventType} events failed: ${error.message}`));
      }
    }

    // Strategy 2: Try standard Arbitrum event signatures
    const standardEvents = this.getStandardArbitrumEvents(eventType);
    
    for (const [eventName, eventSignature] of standardEvents) {
      console.log(chalk.gray(`🔍 Trying standard ${eventType} event: ${eventName}...`));
      try {
        const eventHash = ethers.id(eventSignature);
        const logs = await client.getL1Logs({
          address: contractAddress,
          topics: [eventHash],
          fromBlock: fromBlockHex,
          toBlock: 'latest'
        });
        
        if (logs.length > 0) {
          console.log(chalk.green(`✅ Found ${logs.length} ${eventType} events using ${eventName}`));
          return logs;
        } else {
          console.log(chalk.gray(`   No events found for ${eventName}`));
        }
      } catch (error) {
        console.log(chalk.yellow(`⚠️ ${eventName} failed: ${error.message}`));
      }
    }

    // Strategy 3: Auto-discovery - get all recent events and let user know
    console.log(chalk.gray(`🔍 Attempting auto-discovery for ${eventType} events...`));
    try {
      const allLogs = await client.getL1Logs({
        address: contractAddress,
        fromBlock: fromBlockHex,
        toBlock: 'latest'
      });
      
      if (allLogs.length > 0) {
        console.log(chalk.yellow(`📋 Found ${allLogs.length} total events from ${eventType} contract`));
        console.log(chalk.yellow(`💡 Consider adding custom event signatures to chain config for better accuracy`));
        
        // Group by topic to show what events are available
        const topicCounts = {};
        allLogs.forEach(log => {
          if (log.topics && log.topics[0]) {
            topicCounts[log.topics[0]] = (topicCounts[log.topics[0]] || 0) + 1;
          }
        });
        
        const sortedTopics = Object.entries(topicCounts)
          .sort(([,a], [,b]) => b - a)
          .slice(0, 3); // Show top 3 event types
          
        console.log(chalk.gray(`   Most common event topics:`));
        sortedTopics.forEach(([topic, count]) => {
          console.log(chalk.gray(`   • ${topic}: ${count} events`));
        });
        
        return allLogs;
      }
    } catch (error) {
      console.log(chalk.red(`❌ Auto-discovery failed: ${error.message}`));
    }

    // Strategy 4: Fall back to World Mobile Chain specific (for backwards compatibility)
    if (eventType === 'inbox') {
      console.log(chalk.gray(`🔍 Trying World Mobile Chain fallback for ${eventType}...`));
      try {
        const fallbackLogs = await client.getL1Logs({
          address: contractAddress,
          topics: ['0xff64905f73a67fb594e0f940a8075a860db489ad991e032f48c81123eb52d60b'],
          fromBlock: fromBlockHex,
          toBlock: 'latest'
        });
        if (fallbackLogs.length > 0) {
          console.log(chalk.green(`✅ Found ${fallbackLogs.length} ${eventType} events using World Mobile Chain signature`));
        }
        return fallbackLogs;
      } catch (error) {
        console.log(chalk.yellow(`⚠️ World Mobile Chain fallback failed: ${error.message}`));
      }
    } else if (eventType === 'outbox') {
      console.log(chalk.gray(`🔍 Trying World Mobile Chain fallback for ${eventType}...`));
      try {
        const fallbackLogs = await client.getL1Logs({
          address: contractAddress,
          topics: ['0xb4df3847300f076a369cd76d2314b470a1194d9e8a6bb97f1860aee88a5f6748'],
          fromBlock: fromBlockHex,
          toBlock: 'latest'
        });
        if (fallbackLogs.length > 0) {
          console.log(chalk.green(`✅ Found ${fallbackLogs.length} ${eventType} events using World Mobile Chain signature`));
        }
        return fallbackLogs;
      } catch (error) {
        console.log(chalk.yellow(`⚠️ World Mobile Chain fallback failed: ${error.message}`));
      }
    }

    console.log(chalk.red(`❌ Could not find any ${eventType} events using any method`));
    return [];
  }

  getStandardArbitrumEvents(eventType) {
    if (eventType === 'inbox') {
      return [
        ['InboxMessageDelivered', 'InboxMessageDelivered(uint256,bytes)'], // Most common, try first
        ['MessageDelivered', 'MessageDelivered(uint256,bytes32,address,uint8,address,bytes32,uint256,uint64)'],
        ['InboxMessageDeliveredFromOrigin', 'InboxMessageDeliveredFromOrigin(uint256)'],
        ['RefundAddresses', 'RefundAddresses(address,address)']
      ];
    } else if (eventType === 'outbox') {
      return [
        ['SendRootUpdated', 'SendRootUpdated(bytes32,bytes32)'], // Most common for bridge monitoring, try first
        ['OutboxEntryCreated', 'OutboxEntryCreated(uint256,address,address,uint256)'],
        ['OutBoxTransactionExecuted', 'OutBoxTransactionExecuted(address,address,uint256,uint256)'], 
        ['OutboxTransactionExecuted', 'OutboxTransactionExecuted(address,address,uint256,uint256)']
      ];
    }
    return [];
  }

  async getOptimismBridgeData(client, config, fromBlock, currentBlock) {
    const portalAddress = config.contracts.optimismPortal;
    const l2OutputOracleAddress = config.contracts.l2OutputOracle;

    if (!portalAddress) {
      throw new Error('OptimismPortal address not configured');
    }

    // Transactions deposited (TransactionDeposited events) - query L1 portal
    const depositLogs = await client.getL1Logs({
      address: portalAddress,
      topics: [ethers.id('TransactionDeposited(address,address,uint256,bytes)')],
      fromBlock: `0x${fromBlock.toString(16)}`,
      toBlock: 'latest'
    });

    // Withdrawals proven (WithdrawalProven events) - query L1 portal
    const withdrawalLogs = await client.getL1Logs({
      address: portalAddress,
      topics: [ethers.id('WithdrawalProven(bytes32,address,address)')],
      fromBlock: `0x${fromBlock.toString(16)}`,
      toBlock: 'latest'
    });

    // Similar logic to Arbitrum but adapted for Optimism's challenge period
    const currentTime = Math.floor(Date.now() / 1000);
    const pendingMessages = [];
    let totalFinalizationTime = 0;
    let finalizedCount = 0;

    for (const log of withdrawalLogs.slice(-50)) {
      try {
        const block = await client.getL1Block(log.blockNumber);
        const messageAge = currentTime - Number(block.timestamp);
        
        // Optimism has a 7-day challenge period
        if (messageAge < 604800) { // 7 days
          pendingMessages.push({
            age: messageAge,
            blockNumber: log.blockNumber,
            txHash: log.transactionHash
          });
        } else {
          totalFinalizationTime += messageAge;
          finalizedCount++;
        }
      } catch (error) {
        continue;
      }
    }

    const avgFinalizationTime = finalizedCount > 0 ? totalFinalizationTime / finalizedCount : 0;
    const oldestPendingAge = pendingMessages.length > 0 
      ? Math.max(...pendingMessages.map(m => m.age)) 
      : 0;

    return {
      inboxMessages: depositLogs.length,
      outboxMessages: withdrawalLogs.length,
      pendingMessages,
      avgFinalizationTime,
      oldestPendingAge,
      error: null
    };
  }

  generateBridgeAlerts(bridgeData, config) {
    const alerts = [];

    if (bridgeData.error) {
      alerts.push({
        level: 'error',
        message: `Bridge data error: ${bridgeData.error}`
      });
      return alerts;
    }

    // Check for old pending messages
    if (bridgeData.oldestPendingAge > config.alerts.bridgeMessageDelay) {
      alerts.push({
        level: 'warning',
        message: `Oldest pending message is ${formatDuration(bridgeData.oldestPendingAge)} old (> ${formatDuration(config.alerts.bridgeMessageDelay)} threshold)`
      });
    }

    // Check for many pending messages
    if (bridgeData.pendingMessages.length > 100) {
      alerts.push({
        level: 'warning',
        message: `High number of pending messages: ${bridgeData.pendingMessages.length}`
      });
    }

    // Check if finalization time is unusually long
    if (bridgeData.avgFinalizationTime > 864000) { // More than 10 days
      alerts.push({
        level: 'warning',
        message: `Average finalization time is high: ${formatDuration(bridgeData.avgFinalizationTime)}`
      });
    }

    return alerts;
  }

  displayResults(bridgeData, alerts) {
    console.log(chalk.bold.blue('Bridge Message Status\n'));

    if (bridgeData.error) {
      console.log(chalk.red(`Error: ${bridgeData.error}\n`));
      return;
    }

    // Create bridge status table
    const table = new Table({
      style: { 'padding-left': 1, 'padding-right': 1 },
      colWidths: [25, 30]
    });

    table.push(
      ['Inbox Messages:', formatNumber(bridgeData.inboxMessages)],
      ['Outbox Messages:', formatNumber(bridgeData.outboxMessages)],
      ['Pending Messages:', formatNumber(bridgeData.pendingMessages.length)],
      ['Oldest Pending Msg:', bridgeData.oldestPendingAge > 0 ? formatDuration(bridgeData.oldestPendingAge) : 'None'],
      ['Avg Finalization:', bridgeData.avgFinalizationTime > 0 ? formatDuration(bridgeData.avgFinalizationTime) : 'N/A']
    );

    console.log(table.toString());

    // Show recent pending messages
    if (bridgeData.pendingMessages.length > 0) {
      console.log(chalk.bold('\nRecent Pending Messages:'));
      
      const pendingTable = new Table({
        head: ['Age', 'Block', 'TX Hash'],
        style: { 'padding-left': 1, 'padding-right': 1 },
        colWidths: [15, 12, 15]
      });

      const recentPending = bridgeData.pendingMessages
        .sort((a, b) => b.age - a.age)
        .slice(0, 10); // Show top 10 oldest

      for (const msg of recentPending) {
        pendingTable.push([
          formatDuration(msg.age),
          formatNumber(msg.blockNumber),
          msg.txHash.slice(0, 10) + '...'
        ]);
      }

      console.log(pendingTable.toString());
    }

    // Display alerts
    console.log(chalk.bold('\nAlerts:'));
    if (alerts.length === 0) {
      console.log(formatAlert('None', 'success'));
    } else {
      alerts.forEach(alert => {
        console.log(formatAlert(alert.message, alert.level));
      });
    }

    console.log('\n');
  }
}

module.exports = { BridgeCommand };