#!/usr/bin/env node

const { program } = require('commander');
const chalk = require('chalk');
const { StatusCommand } = require('../src/commands/status');
const { FeesCommand } = require('../src/commands/fees');
const { VaultsCommand } = require('../src/commands/vaults');
const { BridgeCommand } = require('../src/commands/bridge');
const { GasCommand } = require('../src/commands/gas');
const { StatsCommand } = require('../src/commands/stats');
const { DashboardCommand } = require('../src/commands/dashboard');
const { ListCommand } = require('../src/commands/list');
const { AddChainCommand } = require('../src/commands/add-chain');
const { OverviewCommand } = require('../src/commands/overview');


program
  .name('rollup')
  .description('Rollup chain health and economics monitoring tool')
  .version('0.1.0');

// Status command
program
  .command('status')
  .description('Show chain status and block information')
  .argument('<chain>', 'Chain name (e.g., worldchain-mainnet)')
  .option('-w, --watch', 'Watch mode - refresh every 10 seconds')
  .action(async (chain, options) => {
    try {
      const statusCmd = new StatusCommand();
      await statusCmd.execute(chain, options);
    } catch (error) {
      console.error(chalk.red('Error:'), error.message);
      process.exit(1);
    }
  });

// Fees command
program
  .command('fees')
  .description('Show fee collection and L1 costs')
  .argument('<chain>', 'Chain name (e.g., worldchain-mainnet)')
  .option('--since <period>', 'Time period (e.g., 1h, 24h, 7d)', '24h')
  .action(async (chain, options) => {
    try {
      const feesCmd = new FeesCommand();
      await feesCmd.execute(chain, options);
    } catch (error) {
      console.error(chalk.red('Error:'), error.message);
      process.exit(1);
    }
  });

// Vaults command
program
  .command('vaults')
  .description('Show vault balances and withdrawal history')
  .argument('<chain>', 'Chain name (e.g., worldchain-mainnet)')
  .action(async (chain, options) => {
    try {
      const vaultsCmd = new VaultsCommand();
      await vaultsCmd.execute(chain, options);
    } catch (error) {
      console.error(chalk.red('Error:'), error.message);
      process.exit(1);
    }
  });

// Bridge command
program
  .command('bridge')
  .description('Show bridge message counts and finalization delays')
  .argument('<chain>', 'Chain name (e.g., worldchain-mainnet)')
  .action(async (chain, options) => {
    try {
      const bridgeCmd = new BridgeCommand();
      await bridgeCmd.execute(chain, options);
    } catch (error) {
      console.error(chalk.red('Error:'), error.message);
      process.exit(1);
    }
  });

// Gas command
program
  .command('gas')
  .description('Show gas price information')
  .argument('<chain>', 'Chain name (e.g., worldchain-mainnet)')
  .action(async (chain, options) => {
    try {
      const gasCmd = new GasCommand();
      await gasCmd.execute(chain, options);
    } catch (error) {
      console.error(chalk.red('Error:'), error.message);
      process.exit(1);
    }
  });

// Stats command
program
  .command('stats')
  .description('Show general chain statistics')
  .argument('<chain>', 'Chain name (e.g., worldchain-mainnet)')
  .option('--since <period>', 'Time period (e.g., 1h, 24h, 7d)', '24h')
  .action(async (chain, options) => {
    try {
      const statsCmd = new StatsCommand();
      await statsCmd.execute(chain, options);
    } catch (error) {
      console.error(chalk.red('Error:'), error.message);
      process.exit(1);
    }
  });

// Dashboard command
program
  .command('dashboard')
  .description('Start web dashboard')
  .argument('<chain>', 'Chain name (e.g., worldchain-mainnet)')
  .option('-p, --port <port>', 'Port to run dashboard on', '3000')
  .action(async (chain, options) => {
    try {
      const dashboardCmd = new DashboardCommand();
      await dashboardCmd.execute(chain, options);
    } catch (error) {
      console.error(chalk.red('Error:'), error.message);
      process.exit(1);
    }
  });

// List command
program
  .command('list')
  .description('List all supported chains and rollup stacks')
  .option('--by-stack', 'Group chains by rollup stack type')
  .action(async (options) => {
    try {
      const listCmd = new ListCommand();
      await listCmd.execute(options);
    } catch (error) {
      console.error(chalk.red('Error:'), error.message);
      process.exit(1);
    }
  });

// Add chain command
program
  .command('add-chain')
  .description('Add a new chain for monitoring (interactive setup with bridge config import for Arbitrum)')
  .action(async (options) => {
    try {
      const addChainCmd = new AddChainCommand();
      await addChainCmd.execute(options);
    } catch (error) {
      console.error(chalk.red('Error:'), error.message);
      process.exit(1);
    }
  });

// Overview command - runs all commands
program
  .command('overview')
  .description('Run complete health check across all commands')
  .argument('<chain>', 'Chain name (e.g., worldchain-mainnet)')
  .option('--since <period>', 'Time period for fees/stats (e.g., 1h, 24h, 7d)', '24h')
  .action(async (chain, options) => {
    try {
      const overviewCmd = new OverviewCommand();
      await overviewCmd.execute(chain, options);
    } catch (error) {
      console.error(chalk.red('Error:'), error.message);
      process.exit(1);
    }
  });



// Error handler for unknown commands
program.on('command:*', function (operands) {
  console.error(chalk.red(`Unknown command: ${operands[0]}`));
  console.log('See --help for available commands');
  process.exitCode = 1;
});

// Parse command line arguments
program.parse();
