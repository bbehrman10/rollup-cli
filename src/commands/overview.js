const chalk = require('chalk');
const { StatusCommand } = require('./status');
const { FeesCommand } = require('./fees');
const { VaultsCommand } = require('./vaults');
const { BridgeCommand } = require('./bridge');
const { GasCommand } = require('./gas');
const { StatsCommand } = require('./stats');
const { getChainConfig } = require('../config/chains');

class OverviewCommand {
  async execute(chainName, options = {}) {
    const config = getChainConfig(chainName);
    const startTime = Date.now();

    // Print header
    console.log(chalk.bold.blue('='.repeat(80)));
    console.log(chalk.bold.blue(`🔍 COMPLETE ROLLUP OVERVIEW: ${config.name}`));
    console.log(chalk.bold.blue('='.repeat(80)));
    console.log(chalk.gray(`Stack: ${config.stack} | Gas Token: ${config.gasToken?.symbol || 'ETH'} | Started: ${new Date().toLocaleTimeString()}`));
    console.log();

    const commands = [
      { name: 'Status', command: new StatusCommand(), icon: '🟢' },
      { name: 'Gas', command: new GasCommand(), icon: '⛽' },
      { name: 'Fees', command: new FeesCommand(), icon: '💰' },
      { name: 'Vaults', command: new VaultsCommand(), icon: '🏦' },
      { name: 'Bridge', command: new BridgeCommand(), icon: '🌉' },
      { name: 'Stats', command: new StatsCommand(), icon: '📊' }
    ];

    const results = [];
    let successCount = 0;
    let failureCount = 0;

    // Execute each command
    for (const { name, command, icon } of commands) {
      const commandStartTime = Date.now();
      
      console.log(chalk.bold.cyan(`${icon} ${name.toUpperCase()}`));
      console.log(chalk.cyan('-'.repeat(40)));

      try {
        await command.execute(chainName, options);
        const duration = Date.now() - commandStartTime;
        results.push({ name, status: 'success', duration, icon });
        successCount++;
        
        console.log(chalk.green(`✅ ${name} completed in ${duration}ms`));
      } catch (error) {
        const duration = Date.now() - commandStartTime;
        results.push({ name, status: 'failed', duration, error: error.message, icon });
        failureCount++;
        
        console.log(chalk.red(`❌ ${name} failed: ${error.message}`));
      }

      // Add spacing between commands (except for the last one)
      if (commands.indexOf(commands.find(c => c.name === name)) < commands.length - 1) {
        console.log('\n' + chalk.gray('─'.repeat(60)) + '\n');
      }
    }

    // Print summary
    this.printSummary(config, results, successCount, failureCount, startTime);
  }

  printSummary(config, results, successCount, failureCount, startTime) {
    const totalDuration = Date.now() - startTime;
    
    console.log('\n');
    console.log(chalk.bold.blue('='.repeat(80)));
    console.log(chalk.bold.blue('📋 OVERVIEW SUMMARY'));
    console.log(chalk.bold.blue('='.repeat(80)));
    
    console.log(chalk.bold(`Chain: ${config.name}`));
    console.log(chalk.bold(`Total Time: ${(totalDuration / 1000).toFixed(1)}s`));
    console.log();

    // Command status summary
    console.log(chalk.bold('Command Results:'));
    results.forEach(result => {
      const statusIcon = result.status === 'success' ? '✅' : '❌';
      const statusColor = result.status === 'success' ? chalk.green : chalk.red;
      const duration = `${result.duration}ms`;
      
      if (result.status === 'success') {
        console.log(`  ${result.icon} ${statusIcon} ${chalk.bold(result.name)}: ${statusColor('SUCCESS')} (${duration})`);
      } else {
        console.log(`  ${result.icon} ${statusIcon} ${chalk.bold(result.name)}: ${statusColor('FAILED')} (${duration})`);
        console.log(`    ${chalk.red('→')} ${chalk.gray(result.error)}`);
      }
    });

    console.log();
    
    // Overall status
    if (failureCount === 0) {
      console.log(chalk.bold.green(`🎉 ALL COMMANDS SUCCESSFUL (${successCount}/${results.length})`));
    } else if (successCount > 0) {
      console.log(chalk.bold.yellow(`⚠️  PARTIAL SUCCESS (${successCount}/${results.length} commands passed)`));
    } else {
      console.log(chalk.bold.red(`❌ ALL COMMANDS FAILED (0/${results.length})`));
    }

    // Performance insights
    const avgDuration = results.reduce((sum, r) => sum + r.duration, 0) / results.length;
    const slowestCommand = results.reduce((max, r) => r.duration > max.duration ? r : max);
    
    console.log();
    console.log(chalk.bold('Performance:'));
    console.log(`  Average: ${avgDuration.toFixed(0)}ms per command`);
    console.log(`  Slowest: ${slowestCommand.name} (${slowestCommand.duration}ms)`);
    
    console.log('\n' + chalk.bold.blue('='.repeat(80)));
    console.log(chalk.gray(`Completed at ${new Date().toLocaleTimeString()}`));
  }
}

module.exports = { OverviewCommand };
