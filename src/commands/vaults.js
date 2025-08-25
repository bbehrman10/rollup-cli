const chalk = require('chalk');
const Table = require('cli-table3');
const { ethers } = require('ethers');
const { RpcClient } = require('../client/rpc');
const { getChainConfig, getVaultAddresses } = require('../config/chains');
const { 
  formatToken,
  formatEth, 
  formatTimestamp, 
  formatTxHash,
  formatAlert 
} = require('../utils/formatting');

class VaultsCommand {
  async execute(chainName, options = {}) {
    const config = getChainConfig(chainName);
    const client = new RpcClient(config.rpc, config.l1Rpc);

    try {
      console.log(chalk.blue(`\nVault Status for ${config.name}\n`));

      const vaultData = await this.getVaultData(client, config);
      const alerts = this.generateVaultAlerts(vaultData, config);
      
      this.displayResults(vaultData, alerts, config);

    } catch (error) {
      console.error(chalk.red('Failed to fetch vault data:'), error.message);
    }
  }

  async getVaultData(client, config) {
    const vaults = [];
    let vaultConfigs = [];
    
    // Handle Arbitrum chains with dynamic fee account discovery
    if (config.stack === 'arbitrum') {
      console.log(chalk.gray('Discovering Arbitrum fee accounts...'));
      
      try {
        const arbFeeAccounts = await client.getArbitrumFeeAccounts();
        
        if (arbFeeAccounts.infraFeeAccount) {
          vaultConfigs.push({
            name: 'Infra Fee Account',
            type: 'infraFeeAccount',
            address: arbFeeAccounts.infraFeeAccount
          });
        }
        
        if (arbFeeAccounts.networkFeeAccount) {
          vaultConfigs.push({
            name: 'Network Fee Account', 
            type: 'networkFeeAccount',
            address: arbFeeAccounts.networkFeeAccount
          });
        }
        
        if (vaultConfigs.length === 0) {
          vaults.push({
            name: 'Arbitrum Fee Discovery',
            address: 'N/A',
            balance: BigInt(0),
            lastWithdrawal: null,
            error: 'Could not discover Arbitrum fee accounts via ArbSys contract calls'
          });
          return vaults;
        }
        
      } catch (error) {
        vaults.push({
          name: 'Arbitrum Fee Discovery Error',
          address: 'N/A',
          balance: BigInt(0),
          lastWithdrawal: null,
          error: `Failed to discover fee accounts: ${error.message}`
        });
        return vaults;
      }
      
    } else {
      // Get vault addresses based on stack type (for OP Stack, etc.)
      const vaultAddresses = getVaultAddresses(config);
      
      // Convert to vault configs with proper names
      Object.entries(vaultAddresses).forEach(([vaultType, address]) => {
        const vaultNames = {
          baseFeeVault: 'Base Fee Vault',
          l1FeeVault: 'L1 Fee Vault',
          sequencerFeeVault: 'Sequencer Fee Vault',
          networkFeeAccount: 'Network Fee Account',
          feeVault: 'Fee Vault'
        };
        
        vaultConfigs.push({
          name: vaultNames[vaultType] || vaultType,
          type: vaultType,
          address: address
        });
      });

      // If no vaults configured for this stack, show helpful message
      if (vaultConfigs.length === 0) {
        const stackInfo = config.stackConfig;
        const supportedVaults = stackInfo.vaultTypes.join(', ');
        
        vaults.push({
          name: `${config.stackConfig.name} Stack`,
          address: 'N/A',
          balance: BigInt(0),
          lastWithdrawal: null,
          error: `No vault addresses configured. ${config.stackConfig.name} typically uses: ${supportedVaults}`
        });
        
        if (config.isCustom) {
          vaults.push({
            name: 'Custom Chain Note',
            address: 'N/A', 
            balance: BigInt(0),
            lastWithdrawal: null,
            error: 'For custom chains, vault monitoring requires specific contract addresses'
          });
        }
        
        return vaults;
      }
    }

    // Get current balances
    const currentBlock = await client.getLatestBlockNumber();
    
    for (const vaultConfig of vaultConfigs) {
      if (!vaultConfig.address) {
        vaults.push({
          name: vaultConfig.name,
          type: vaultConfig.type,
          address: 'N/A',
          balance: BigInt(0),
          lastWithdrawal: null,
          error: 'Address not configured'
        });
        continue;
      }

      try {
        const balance = await client.getBalance(vaultConfig.address);
        const lastWithdrawal = await this.getLastWithdrawal(client, vaultConfig.address, currentBlock);

        vaults.push({
          name: vaultConfig.name,
          type: vaultConfig.type,
          address: vaultConfig.address,
          balance,
          lastWithdrawal,
          error: null
        });
      } catch (error) {
        vaults.push({
          name: vaultConfig.name,
          type: vaultConfig.type,
          address: vaultConfig.address,
          balance: BigInt(0),
          lastWithdrawal: null,
          error: error.message
        });
      }
    }

    return vaults;
  }

  async getLastWithdrawal(client, vaultAddress, currentBlock) {
    try {
      // Search last 7 days of blocks (~100k blocks) efficiently using log filters
      const fromBlock = Math.max(0, currentBlock - 100000);
      
      console.log(chalk.gray(`  🔍 Searching for withdrawals (${fromBlock} to ${currentBlock})...`));

      let lastWithdrawal = null;

      // Approach 1: Look for Withdrawal events (most common for OP Stack vaults)
      try {
        const withdrawalTopic = ethers.id('Withdrawal(address,uint256)');
        const logs = await client.getLogs({
          address: vaultAddress,
          topics: [withdrawalTopic],
          fromBlock: `0x${fromBlock.toString(16)}`,
          toBlock: 'latest'
        });

        if (logs && logs.length > 0) {
          console.log(chalk.gray(`    ✅ Found ${logs.length} Withdrawal events`));
          const recentLog = logs[logs.length - 1];
          const block = await client.getBlock(recentLog.blockNumber);
          
          lastWithdrawal = {
            timestamp: Number(block.timestamp),
            txHash: recentLog.transactionHash,
            blockNumber: recentLog.blockNumber,
            type: 'Withdrawal'
          };
        }
      } catch (error) {
        console.log(chalk.gray(`    No Withdrawal events: ${error.message}`));
      }

      // Approach 2: Look for generic Transfer events FROM this vault
      if (!lastWithdrawal) {
        try {
          const transferTopic = ethers.id('Transfer(address,address,uint256)');
          const logs = await client.getLogs({
            topics: [transferTopic, `0x${vaultAddress.slice(2).padStart(64, '0')}`], // FROM this address
            fromBlock: `0x${fromBlock.toString(16)}`,
            toBlock: 'latest'
          });

          if (logs && logs.length > 0) {
            console.log(chalk.gray(`    ✅ Found ${logs.length} Transfer events`));
            const recentLog = logs[logs.length - 1];
            const block = await client.getBlock(recentLog.blockNumber);
            
            lastWithdrawal = {
              timestamp: Number(block.timestamp),
              txHash: recentLog.transactionHash,
              blockNumber: recentLog.blockNumber,
              type: 'Transfer'
            };
          }
        } catch (error) {
          console.log(chalk.gray(`    No Transfer events: ${error.message}`));
        }
      }

      // Approach 3: Look for ANY events from this vault (fallback)
      if (!lastWithdrawal) {
        try {
          const allLogs = await client.getLogs({
            address: vaultAddress,
            fromBlock: `0x${fromBlock.toString(16)}`,
            toBlock: 'latest'
          });

          if (allLogs && allLogs.length > 0) {
            console.log(chalk.gray(`    ✅ Found ${allLogs.length} vault events`));
            const recentLog = allLogs[allLogs.length - 1];
            const block = await client.getBlock(recentLog.blockNumber);
            
            lastWithdrawal = {
              timestamp: Number(block.timestamp),
              txHash: recentLog.transactionHash,
              blockNumber: recentLog.blockNumber,
              type: 'Event'
            };
          }
        } catch (error) {
          console.log(chalk.gray(`    No vault events: ${error.message}`));
        }
      }

      if (!lastWithdrawal) {
        console.log(chalk.gray(`    ❌ No withdrawal activity found in last 7 days`));
      }

      return lastWithdrawal;
    } catch (error) {
      console.warn(chalk.yellow(`Warning: Could not fetch withdrawal history for ${vaultAddress}: ${error.message}`));
      return null;
    }
  }

  generateVaultAlerts(vaultData, config) {
    const alerts = [];
    const gasToken = config.gasToken?.symbol || 'ETH';

    for (const vault of vaultData) {
      if (vault.error) {
        alerts.push({
          level: 'error',
          message: `${vault.name}: ${vault.error}`
        });
        continue;
      }

      // Check balance thresholds
      const balanceEth = Number(ethers.formatEther(vault.balance));
      if (balanceEth < config.alerts.vaultBalanceThreshold) {
        alerts.push({
          level: 'warning',
          message: `${vault.name} balance low (${formatToken(vault.balance, gasToken)} < ${config.alerts.vaultBalanceThreshold} ${gasToken})`
        });
      }

      // Check for very old withdrawals
      if (vault.lastWithdrawal) {
        const currentTime = Math.floor(Date.now() / 1000);
        const daysSinceWithdrawal = (currentTime - vault.lastWithdrawal.timestamp) / 86400;
        
        if (daysSinceWithdrawal > 30) { // More than 30 days
          alerts.push({
            level: 'info',
            message: `${vault.name} last withdrawal was ${Math.floor(daysSinceWithdrawal)} days ago`
          });
        }
      }

      // Check for very high balances (might indicate failed withdrawals)
      if (balanceEth > 10) { // More than 10 tokens
        alerts.push({
          level: 'info',
          message: `${vault.name} has high balance (${formatToken(vault.balance, gasToken)}) - consider withdrawal`
        });
      }
    }

    return alerts;
  }

  displayResults(vaultData, alerts, config) {
    console.log(chalk.bold.blue(`Vault Balances and Withdrawal History (${config.stackConfig.name})\n`));

    const gasToken = config.gasToken?.symbol || 'ETH';

    // Create vault table
    const table = new Table({
      head: ['Vault', `Balance (${gasToken})`, 'Last Withdrawal (7d)', 'TX Hash'],
      style: { 'padding-left': 1, 'padding-right': 1 },
      colWidths: [20, 15, 25, 15]
    });

    for (const vault of vaultData) {
      if (vault.error) {
        table.push([
          vault.name,
          chalk.red('Error'),
          chalk.red(vault.error),
          'N/A'
        ]);
      } else {
        const lastWithdrawalInfo = vault.lastWithdrawal 
          ? formatTimestamp(vault.lastWithdrawal.timestamp)
          : 'No withdrawal (7d)';
        
        const txHashInfo = vault.lastWithdrawal
          ? formatTxHash(vault.lastWithdrawal.txHash)
          : 'N/A';

        table.push([
          vault.name,
          formatEth(vault.balance),
          lastWithdrawalInfo,
          txHashInfo
        ]);
      }
    }

    console.log(table.toString());

    // Display vault addresses
    console.log(chalk.bold('\nVault Addresses:'));
    for (const vault of vaultData) {
      if (vault.address !== 'N/A') {
        console.log(`${vault.name}: ${chalk.gray(vault.address)}`);
      }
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

    // Calculate total balance - FIXED: Deduplicate by address to avoid double-counting
    const totalBalance = this.calculateTotalBalance(vaultData);
    const uniqueAddresses = this.getUniqueAddresses(vaultData);
    
    console.log(chalk.bold(`\nTotal Vault Balance: ${formatToken(totalBalance, gasToken)}`));
    
    // Show deduplication info if there are duplicate addresses
    if (vaultData.filter(v => v.address !== 'N/A').length > uniqueAddresses.length) {
      console.log(chalk.gray(`(${uniqueAddresses.length} unique addresses - duplicate addresses deduplicated)`));
    }

    console.log('\n');
  }

  // Calculate total balance with deduplication by address
  calculateTotalBalance(vaultData) {
    const addressBalances = new Map();
    
    // Group by address and take the balance (should be same for duplicate addresses)
    for (const vault of vaultData) {
      if (vault.address && vault.address !== 'N/A' && !vault.error) {
        addressBalances.set(vault.address, vault.balance);
      }
    }
    
    // Sum unique address balances
    let totalBalance = BigInt(0);
    for (const balance of addressBalances.values()) {
      totalBalance += balance;
    }
    
    return totalBalance;
  }

  // Get list of unique addresses for informational purposes
  getUniqueAddresses(vaultData) {
    const uniqueAddresses = new Set();
    
    for (const vault of vaultData) {
      if (vault.address && vault.address !== 'N/A' && !vault.error) {
        uniqueAddresses.add(vault.address);
      }
    }
    
    return Array.from(uniqueAddresses);
  }
}

module.exports = { VaultsCommand };