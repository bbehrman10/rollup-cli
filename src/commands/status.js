const chalk = require('chalk');
const Table = require('cli-table3');
const { RpcClient } = require('../client/rpc');
const { getChainConfig } = require('../config/chains');
const { 
  formatNumber, 
  formatTimestamp, 
  formatDuration, 
  formatPercentage,
  formatAlert,
  calculateEmptyBlockPercentage 
} = require('../utils/formatting');

class StatusCommand {
  constructor() {
    this.isWatching = false;
    this.watchInterval = null;
  }

  async execute(chainName, options = {}) {
    const config = getChainConfig(chainName);
    const client = new RpcClient(config.rpc, config.l1Rpc);

    if (options.watch) {
      this.isWatching = true;
      console.log(chalk.blue(`Watching ${config.name} status - Press Ctrl+C to exit\n`));
      
      // Set up proper signal handler for this instance
      const signalHandler = () => {
        console.log(chalk.yellow('\nStopping watch mode...'));
        this.stop();
        process.exit(0);
      };
      
      process.on('SIGINT', signalHandler);
      process.on('SIGTERM', signalHandler);
      
      try {
        while (this.isWatching) {
          await this.displayStatus(config, client);
          
          // Use a timeout that can be cancelled
          if (this.isWatching) {
            await new Promise((resolve, reject) => {
              this.watchInterval = setTimeout(() => {
                this.watchInterval = null;
                resolve();
              }, 10000);
            });
          }
          
          if (this.isWatching) {
            process.stdout.write('\x1b[2J\x1b[0f'); // Clear screen
          }
        }
      } finally {
        // Clean up signal handlers and intervals
        process.removeListener('SIGINT', signalHandler);
        process.removeListener('SIGTERM', signalHandler);
        this.stop();
      }
    } else {
      await this.displayStatus(config, client);
    }
  }

  async displayStatus(config, client) {
    try {
      // Get basic block information
      const [latestBlock, safeBlock, finalizedBlock] = await Promise.all([
        client.getBlock('latest'),
        client.getBlock('safe').catch(() => null),
        client.getBlock('finalized').catch(() => null)
      ]);

      // Get recent blocks for analysis
      const recentBlocks = await client.getRecentBlocks(100);
      
      // Calculate metrics
      const currentTime = Math.floor(Date.now() / 1000);
      const timeSinceLastBlock = currentTime - Number(latestBlock.timestamp);
      const emptyBlockPercentage = calculateEmptyBlockPercentage(recentBlocks);
      
      // Get batcher information (if available)
      let batcherLastPost = 'N/A';
      try {
        batcherLastPost = await this.getBatcherLastPost(client, config);
      } catch (error) {
        // Silently fail if batcher info not available
      }

      // Generate alerts
      const alerts = this.generateAlerts(config, timeSinceLastBlock, recentBlocks);

      // Display results
      this.displayResults(config, {
        latestBlock,
        safeBlock,
        finalizedBlock,
        timeSinceLastBlock,
        emptyBlockPercentage,
        batcherLastPost,
        alerts
      });

    } catch (error) {
      console.error(chalk.red('Failed to fetch status:'), error.message);
    }
  }

  async getBatcherLastPost(client, config) {
    // This is a simplified implementation - in practice, you'd need to:
    // 1. Query the batch submission contract on L1
    // 2. Look for recent batch submission events
    // 3. Calculate time since last submission
    
    // For now, return a placeholder
    return 'Unknown';
  }

  generateAlerts(config, timeSinceLastBlock, recentBlocks) {
    const alerts = [];

    // Check if chain is idle
    if (timeSinceLastBlock > config.alerts.blockInterval) {
      alerts.push({
        level: 'warning',
        message: `No new block for ${formatDuration(timeSinceLastBlock)} (> ${config.alerts.blockInterval}s threshold)`
      });
    }

    // Check for high empty block percentage
    const emptyBlockPercentage = calculateEmptyBlockPercentage(recentBlocks);
    
    // Different thresholds for different stack types
    let emptyBlockThreshold = 0.20; // 20% for OP Stack chains (they produce regular blocks)
    if (config.stack === 'arbitrum') {
      emptyBlockThreshold = 0.05; // 5% for Arbitrum (they only produce blocks with transactions)
    }
    
    if (emptyBlockPercentage > emptyBlockThreshold) {
      alerts.push({
        level: 'warning',
        message: `High empty block rate: ${formatPercentage(emptyBlockPercentage)} (> ${formatPercentage(emptyBlockThreshold)} threshold for ${config.stack})`
      });
    }

    // Check recent block production stability
    if (recentBlocks.length > 10) {
      const recentTimestamps = recentBlocks.slice(-10).map(b => Number(b.timestamp));
      const blockTimes = [];
      for (let i = 1; i < recentTimestamps.length; i++) {
        blockTimes.push(recentTimestamps[i] - recentTimestamps[i-1]);
      }
      
      const avgBlockTime = blockTimes.reduce((a, b) => a + b, 0) / blockTimes.length;
      const maxBlockTime = Math.max(...blockTimes);
      
      if (maxBlockTime > avgBlockTime * 3) {
        alerts.push({
          level: 'warning',
          message: `Irregular block times detected (max: ${formatDuration(maxBlockTime)})`
        });
      }
    }

    return alerts;
  }

  displayResults(config, data) {
    const { 
      latestBlock, 
      safeBlock, 
      finalizedBlock, 
      timeSinceLastBlock, 
      emptyBlockPercentage, 
      batcherLastPost, 
      alerts 
    } = data;

    console.log(chalk.bold.blue(`\n${config.name} Status\n`));

    // Create status table
    const table = new Table({
      style: { 'padding-left': 1, 'padding-right': 1 },
      colWidths: [25, 40]
    });

    table.push(
      ['Chain:', config.name],
      ['Stack:', config.stack],
      ['RPC:', config.rpc],
      ['Head:', `${formatNumber(latestBlock.number)}   (${formatTimestamp(latestBlock.timestamp)})`],
      ['Safe:', safeBlock ? formatNumber(safeBlock.number) : 'N/A'],
      ['Finalized:', finalizedBlock ? formatNumber(finalizedBlock.number) : 'N/A'],
      ['Since Last Block:', formatDuration(timeSinceLastBlock)],
      ['Empty Block %:', formatPercentage(emptyBlockPercentage)],
      ['Batcher Last Post:', batcherLastPost]
    );

    console.log(table.toString());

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

  stop() {
    this.isWatching = false;
    // Clear any pending timeout
    if (this.watchInterval) {
      clearTimeout(this.watchInterval);
      this.watchInterval = null;
    }
  }
}



module.exports = { StatusCommand };
