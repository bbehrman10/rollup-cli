const chalk = require('chalk');
const Table = require('cli-table3');
const { getAllChains, getChainConfig, getChainsByStack } = require('../config/chains');
const { getAllStacks } = require('../config/stacks');

class ListCommand {
  async execute(options = {}) {
    console.log(chalk.bold.blue('\nSupported Chains and Rollup Stacks\n'));

    if (options.byStack) {
      this.displayByStack();
    } else {
      this.displayAllChains();
    }
  }

  displayAllChains() {
    const allChains = getAllChains();
    
    const table = new Table({
      head: ['Chain ID', 'Name', 'Stack Type', 'Status'],
      style: { 'padding-left': 1, 'padding-right': 1 },
      colWidths: [25, 30, 15, 15]
    });

    for (const chainId of allChains) {
      try {
        const config = getChainConfig(chainId);
        const status = this.getChainStatus(config);
        
        table.push([
          chainId,
          config.name,
          config.stackConfig.name,
          status
        ]);
      } catch (error) {
        table.push([
          chainId,
          'Error',
          'Unknown',
          chalk.red('Failed')
        ]);
      }
    }

    console.log(table.toString());
    
    console.log(chalk.bold('\nUsage Examples:'));
    console.log(`  rollup status ${allChains[0]}`);
    console.log(`  rollup fees ${allChains[0]} --since 7d`);
    console.log(`  rollup vaults ${allChains[0]}`);
    
    console.log(chalk.gray('\nUse --by-stack to group by rollup stack type'));
    console.log('\n');
  }

  displayByStack() {
    const allStacks = getAllStacks();
    
    for (const stackType of allStacks) {
      const chainsInStack = getChainsByStack(stackType);
      
      if (chainsInStack.length === 0) continue;
      
      console.log(chalk.bold.yellow(`\n${stackType.toUpperCase()} Chains:`));
      
      const table = new Table({
        head: ['Chain ID', 'Name', 'Chain ID (Numeric)', 'RPC Endpoint'],
        style: { 'padding-left': 1, 'padding-right': 1 },
        colWidths: [25, 25, 18, 35]
      });

      for (const chainId of chainsInStack) {
        try {
          const config = getChainConfig(chainId);
          table.push([
            chainId,
            config.name,
            config.chainId || 'N/A',
            config.rpc.slice(0, 32) + '...'
          ]);
        } catch (error) {
          table.push([
            chainId,
            'Error loading config',
            'N/A',
            'N/A'
          ]);
        }
      }

      console.log(table.toString());
    }

    console.log(chalk.bold('\nStack Type Features:'));
    this.displayStackFeatures();
    console.log('\n');
  }

  displayStackFeatures() {
    const allStacks = getAllStacks();
    
    const featureTable = new Table({
      head: ['Stack', 'Default Block Time', 'Vault Types', 'Challenge Period'],
      style: { 'padding-left': 1, 'padding-right': 1 },
      colWidths: [15, 18, 35, 15]
    });

    for (const stackType of allStacks) {
      try {
        const { getStackConfig } = require('../config/stacks');
        const stackConfig = getStackConfig(stackType);
        
        const vaultTypes = stackConfig.vaultTypes.join(', ');
        const challengePeriod = stackConfig.challengePeriod > 0 
          ? `${stackConfig.challengePeriod / 86400}d`
          : 'None';
        
        featureTable.push([
          stackConfig.name,
          `${stackConfig.defaultBlockTime}s`,
          vaultTypes,
          challengePeriod
        ]);
      } catch (error) {
        featureTable.push([
          stackType,
          'Error',
          'Error',
          'Error'
        ]);
      }
    }

    console.log(featureTable.toString());
  }

  getChainStatus(config) {
    // Simple heuristic to determine if chain is likely active
    if (config.rpc.includes('demo')) {
      return chalk.yellow('Demo');
    } else if (config.rpc.includes('alchemy.com')) {
      return chalk.green('Active');
    } else {
      return chalk.gray('Custom');
    }
  }
}

module.exports = { ListCommand };
