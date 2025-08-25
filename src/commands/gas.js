const chalk = require('chalk');
const Table = require('cli-table3');
const { ethers } = require('ethers');
const { RpcClient } = require('../client/rpc');
const { getChainConfig } = require('../config/chains');
const { 
  formatGwei, 
  formatNumber,
  formatAlert 
} = require('../utils/formatting');

class GasCommand {
  async execute(chainName, options = {}) {
    const config = getChainConfig(chainName);
    const client = new RpcClient(config.rpc, config.l1Rpc);

    try {
      console.log(chalk.blue(`\nGas Information for ${config.name}\n`));

      const gasData = await this.getGasData(client, config);
      const alerts = this.generateGasAlerts(gasData, config);
      
      this.displayResults(gasData, alerts);

    } catch (error) {
      console.error(chalk.red('Failed to fetch gas data:'), error.message);
    }
  }

  async getGasData(client, config) {
    try {
      // Get current block and fee data
      const currentBlock = await client.getBlock('latest');
      const feeData = await client.provider.getFeeData();

      // Get fee history for analysis
      const feeHistory = await client.getFeeHistory(100, 'latest', [10, 50, 90]);
      
      // Get L1 gas price if available
      let l1GasData = null;
      if (client.l1Provider) {
        try {
          l1GasData = await client.getL1GasPrice();
        } catch (error) {
          console.warn(chalk.yellow('Warning: Could not fetch L1 gas price'));
        }
      }

      // Get recent blocks for gas usage analysis
      const recentBlocks = await client.getRecentBlocks(50, false);

      // Calculate gas usage statistics
      const gasUsageStats = this.calculateGasUsageStats(recentBlocks);

      // Analyze fee history
      const feeAnalysis = this.analyzeFeeHistory(feeHistory);

      return {
        currentBlock,
        feeData,
        feeHistory,
        l1GasData,
        gasUsageStats,
        feeAnalysis,
        error: null
      };

    } catch (error) {
      return {
        currentBlock: null,
        feeData: null,
        feeHistory: null,
        l1GasData: null,
        gasUsageStats: null,
        feeAnalysis: null,
        error: error.message
      };
    }
  }

  calculateGasUsageStats(blocks) {
    if (!blocks || blocks.length === 0) {
      return {
        avgGasPerBlock: 0,
        maxGasPerBlock: 0,
        avgGasUsed: 0,
        gasUtilization: 0,
        totalTransactions: 0
      };
    }

    let totalGasUsed = BigInt(0);
    let totalGasLimit = BigInt(0);
    let maxGasUsed = BigInt(0);
    let totalTransactions = 0;

    for (const block of blocks) {
      if (!block) continue;
      
      const gasUsed = block.gasUsed || BigInt(0);
      const gasLimit = block.gasLimit || BigInt(0);
      
      totalGasUsed += gasUsed;
      totalGasLimit += gasLimit;
      totalTransactions += block.transactions ? block.transactions.length : 0;
      
      if (gasUsed > maxGasUsed) {
        maxGasUsed = gasUsed;
      }
    }

    const avgGasPerBlock = blocks.length > 0 ? totalGasUsed / BigInt(blocks.length) : BigInt(0);
    const avgGasUsed = totalTransactions > 0 ? totalGasUsed / BigInt(totalTransactions) : BigInt(0);
    const gasUtilization = totalGasLimit > 0 ? Number(totalGasUsed * BigInt(100) / totalGasLimit) / 100 : 0;

    return {
      avgGasPerBlock: Number(avgGasPerBlock),
      maxGasPerBlock: Number(maxGasUsed),
      avgGasUsed: Number(avgGasUsed),
      gasUtilization,
      totalTransactions
    };
  }

  analyzeFeeHistory(feeHistory) {
    if (!feeHistory || !feeHistory.baseFeePerGas || !feeHistory.reward) {
      return {
        avgBaseFee: BigInt(0),
        minBaseFee: BigInt(0),
        maxBaseFee: BigInt(0),
        avgPriorityFee: BigInt(0),
        p10PriorityFee: BigInt(0),
        p50PriorityFee: BigInt(0),
        p90PriorityFee: BigInt(0)
      };
    }

    const baseFees = feeHistory.baseFeePerGas.map(fee => BigInt(fee));
    const rewards = feeHistory.reward || [];

    // Calculate base fee statistics
    const totalBaseFee = baseFees.reduce((sum, fee) => sum + fee, BigInt(0));
    const avgBaseFee = baseFees.length > 0 ? totalBaseFee / BigInt(baseFees.length) : BigInt(0);
    const minBaseFee = baseFees.length > 0 ? baseFees.reduce((min, fee) => fee < min ? fee : min) : BigInt(0);
    const maxBaseFee = baseFees.length > 0 ? baseFees.reduce((max, fee) => fee > max ? fee : max) : BigInt(0);

    // Calculate priority fee statistics
    let avgPriorityFee = BigInt(0);
    let p10PriorityFee = BigInt(0);
    let p50PriorityFee = BigInt(0);
    let p90PriorityFee = BigInt(0);

    if (rewards.length > 0) {
      const allRewards = rewards.flat().map(reward => BigInt(reward || '0'));
      if (allRewards.length > 0) {
        const totalRewards = allRewards.reduce((sum, reward) => sum + reward, BigInt(0));
        avgPriorityFee = totalRewards / BigInt(allRewards.length);

        // For percentiles, we need to sort and pick values
        const sortedRewards = allRewards.sort((a, b) => a < b ? -1 : 1);
        const len = sortedRewards.length;
        p10PriorityFee = sortedRewards[Math.floor(len * 0.1)] || BigInt(0);
        p50PriorityFee = sortedRewards[Math.floor(len * 0.5)] || BigInt(0);
        p90PriorityFee = sortedRewards[Math.floor(len * 0.9)] || BigInt(0);
      }
    }

    return {
      avgBaseFee,
      minBaseFee,
      maxBaseFee,
      avgPriorityFee,
      p10PriorityFee,
      p50PriorityFee,
      p90PriorityFee
    };
  }

  generateGasAlerts(gasData, config) {
    const alerts = [];

    if (gasData.error) {
      alerts.push({
        level: 'error',
        message: `Gas data error: ${gasData.error}`
      });
      return alerts;
    }

    // Check for high gas utilization
    if (gasData.gasUsageStats && gasData.gasUsageStats.gasUtilization > 0.9) {
      alerts.push({
        level: 'warning',
        message: `High gas utilization: ${(gasData.gasUsageStats.gasUtilization * 100).toFixed(1)}%`
      });
    }

    // Check for very high base fees
    if (gasData.currentBlock && gasData.currentBlock.baseFeePerGas) {
      const baseFeeGwei = Number(ethers.formatUnits(gasData.currentBlock.baseFeePerGas, 'gwei'));
      if (baseFeeGwei > 50) { // Adjust threshold as needed
        alerts.push({
          level: 'warning',
          message: `High base fee: ${baseFeeGwei.toFixed(2)} gwei`
        });
      }
    }

    // Check if L1 gas is very expensive (affects rollup costs)
    if (gasData.l1GasData && gasData.l1GasData.gasPrice) {
      const l1GasGwei = Number(ethers.formatUnits(gasData.l1GasData.gasPrice, 'gwei'));
      if (l1GasGwei > 100) {
        alerts.push({
          level: 'info',
          message: `High L1 gas price may increase rollup costs: ${l1GasGwei.toFixed(2)} gwei`
        });
      }
    }

    return alerts;
  }

  displayResults(gasData, alerts) {
    console.log(chalk.bold.blue('Current Gas Information\n'));

    if (gasData.error) {
      console.log(chalk.red(`Error: ${gasData.error}\n`));
      return;
    }

    // Current gas prices table
    const currentTable = new Table({
      style: { 'padding-left': 1, 'padding-right': 1 },
      colWidths: [25, 25]
    });

    if (gasData.currentBlock && gasData.feeData) {
      currentTable.push(
        ['L2 BaseFee:', gasData.currentBlock.baseFeePerGas ? `${formatGwei(gasData.currentBlock.baseFeePerGas)} gwei` : 'N/A'],
        ['Suggested Gas Price:', gasData.feeData.gasPrice ? `${formatGwei(gasData.feeData.gasPrice)} gwei` : 'N/A'],
        ['Max Priority Fee:', gasData.feeData.maxPriorityFeePerGas ? `${formatGwei(gasData.feeData.maxPriorityFeePerGas)} gwei` : 'N/A']
      );

      if (gasData.l1GasData && gasData.l1GasData.gasPrice) {
        currentTable.push(['Parent L1 BaseFee:', `${formatGwei(gasData.l1GasData.gasPrice)} gwei`]);
      } else {
        currentTable.push(['Parent L1 BaseFee:', 'N/A']);
      }
    }

    console.log(currentTable.toString());

    // Fee analysis table
    if (gasData.feeAnalysis) {
      console.log(chalk.bold('\nFee History Analysis (Last 100 blocks):\n'));
      
      const analysisTable = new Table({
        style: { 'padding-left': 1, 'padding-right': 1 },
        colWidths: [25, 25]
      });

      analysisTable.push(
        ['Avg BaseFee:', `${formatGwei(gasData.feeAnalysis.avgBaseFee)} gwei`],
        ['Min BaseFee:', `${formatGwei(gasData.feeAnalysis.minBaseFee)} gwei`],
        ['Max BaseFee:', `${formatGwei(gasData.feeAnalysis.maxBaseFee)} gwei`],
        ['Avg Priority Fee:', `${formatGwei(gasData.feeAnalysis.avgPriorityFee)} gwei`],
        ['P50 Priority Fee:', `${formatGwei(gasData.feeAnalysis.p50PriorityFee)} gwei`],
        ['P90 Priority Fee:', `${formatGwei(gasData.feeAnalysis.p90PriorityFee)} gwei`]
      );

      console.log(analysisTable.toString());
    }

    // Gas usage statistics
    if (gasData.gasUsageStats) {
      console.log(chalk.bold('\nGas Usage Statistics (Last 50 blocks):\n'));
      
      const usageTable = new Table({
        style: { 'padding-left': 1, 'padding-right': 1 },
        colWidths: [25, 25]
      });

      usageTable.push(
        ['Avg Gas / Block:', formatNumber(gasData.gasUsageStats.avgGasPerBlock)],
        ['Max Gas / Block:', formatNumber(gasData.gasUsageStats.maxGasPerBlock)],
        ['Avg Gas / TX:', formatNumber(gasData.gasUsageStats.avgGasUsed)],
        ['Gas Utilization:', `${(gasData.gasUsageStats.gasUtilization * 100).toFixed(1)}%`],
        ['Total Transactions:', formatNumber(gasData.gasUsageStats.totalTransactions)]
      );

      console.log(usageTable.toString());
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

module.exports = { GasCommand };
