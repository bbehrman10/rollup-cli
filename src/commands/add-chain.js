const chalk = require('chalk');
const readline = require('readline');
const fs = require('fs').promises;
const path = require('path');
const { ethers } = require('ethers');
const { getAllStacks } = require('../config/stacks');
const { convertBridgeConfig } = require('../utils/bridgeConfig');

class AddChainCommand {
  async execute(options = {}) {
    await this.runInteractivePrompt();
  }

  async runInteractivePrompt() {
    console.log(chalk.bold.blue('\n🚀 Add New Rollup Chain\n'));
    console.log(chalk.gray('This will guide you through adding a new chain to the monitoring tool.'));
    console.log(chalk.gray('You can press Ctrl+C at any time to cancel.\n'));

    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout
    });

    try {
      const chainConfig = await this.collectChainInfo(rl);
      await this.validateAndSaveChain(chainConfig);
    } catch (error) {
      if (error.message === 'CANCELLED') {
        console.log(chalk.yellow('\n⏹️  Setup cancelled by user.\n'));
        return;
      }
      console.error(chalk.red('\n❌ Error:'), error.message);
    } finally {
      rl.close();
    }
  }

  async collectChainInfo(rl) {
    const chainConfig = {};

    // Chain ID/Name
    chainConfig.id = await this.prompt(rl, 
      chalk.cyan('Chain ID/Name') + chalk.gray(' (e.g., my-chain-mainnet): '), 
      { required: true, validate: this.validateChainId }
    );

    // Display Name
    chainConfig.name = await this.prompt(rl, 
      chalk.cyan('Display Name') + chalk.gray(' (e.g., My Chain Mainnet): '), 
      { required: true }
    );

    // Stack Type
    console.log(chalk.yellow('\nAvailable Stack Types:'));
    const stacks = getAllStacks();
    stacks.forEach((stack, index) => {
      const { getStackConfig } = require('../config/stacks');
      const stackConfig = getStackConfig(stack);
      console.log(`  ${index + 1}. ${chalk.cyan(stack)} - ${stackConfig.name}`);
    });

    const stackChoice = await this.prompt(rl, 
      chalk.cyan('Stack Type') + chalk.gray(' (enter number or name): '), 
      { required: true, validate: (input) => this.validateStackChoice(input, stacks) }
    );
    
    chainConfig.stack = this.parseStackChoice(stackChoice, stacks);

    // Check if Arbitrum and offer bridge config import
    if (chainConfig.stack === 'arbitrum') {
      console.log(chalk.yellow('\n🌉 Bridge Configuration (Optional):'));
      const bridgeConfigJson = await this.prompt(rl, 
        chalk.cyan('Paste bridge config JSON') + chalk.gray(' (or press Enter to skip): '), 
        { allowEmpty: true }
      );

      if (bridgeConfigJson.trim()) {
        try {
          const bridgeConfigData = JSON.parse(bridgeConfigJson);
          const bridgeConfig = convertBridgeConfig(bridgeConfigData);
          Object.assign(chainConfig, bridgeConfig);
          console.log(chalk.green('✅ Bridge config imported! Pre-filled chain settings.'));
          console.log(chalk.gray('You can customize the remaining details below...'));
        } catch (error) {
          console.log(chalk.yellow('⚠️  Invalid JSON, continuing with manual setup...'));
        }
      }
    }

    // RPC URL (skip if already configured from bridge config)
    if (!chainConfig.rpc) {
      console.log(chalk.yellow('\nRPC Configuration:'));
      const rpcChoice = await this.prompt(rl, 
        chalk.cyan('RPC type') + chalk.gray(' (1=Alchemy template, 2=Custom URL): '), 
        { default: '1' }
      );

      if (rpcChoice === '1' || rpcChoice.toLowerCase().includes('alchemy')) {
        const alchemyNetwork = await this.prompt(rl, 
          chalk.cyan('Alchemy network name') + chalk.gray(' (e.g., worldchain-mainnet, humanity-mainnet): '), 
          { required: true }
        );
        chainConfig.rpc = { alchemy: alchemyNetwork };
      } else {
        const useTemplate = await this.prompt(rl, 
          chalk.cyan('Use template with API key?') + chalk.gray(' (y/N): '), 
          { default: 'n' }
        );
        
        if (useTemplate.toLowerCase().startsWith('y')) {
          const template = await this.prompt(rl, 
            chalk.cyan('RPC URL template') + chalk.gray(' (use {{API_KEY}} for variable): '), 
            { required: true, validate: this.validateTemplate }
          );
          const envVar = await this.prompt(rl, 
            chalk.cyan('Environment variable name') + chalk.gray(' (e.g., ALCHEMY_API_KEY): '), 
            { default: 'ALCHEMY_API_KEY' }
          );
          chainConfig.rpc = { template, env: envVar };
        } else {
          chainConfig.rpc = await this.prompt(rl, 
            chalk.cyan('RPC URL') + chalk.gray(' (e.g., https://your-chain.com): '), 
            { required: true, validate: this.validateURL }
          );
        }
      }
    } else {
      console.log(chalk.yellow('\nRPC Configuration (from bridge config):'));
      console.log(chalk.gray(`  Using: ${JSON.stringify(chainConfig.rpc)}`));
    }

    // Auto-detect chain properties
    console.log(chalk.gray('\n🔍 Testing RPC connection and detecting chain properties...\n'));
    const detectedProps = await this.detectChainProperties(chainConfig.rpc);
    
    if (detectedProps.chainId && !chainConfig.chainId) {
      console.log(chalk.green('✅ RPC connection successful'));
      console.log(chalk.gray(`   Detected chain ID: ${detectedProps.chainId}`));
      console.log(chalk.gray(`   Latest block: ${detectedProps.latestBlock}`));
      chainConfig.chainId = detectedProps.chainId;
    } else if (chainConfig.chainId) {
      console.log(chalk.green('✅ Chain ID from bridge config'));
      console.log(chalk.gray(`   Chain ID: ${chainConfig.chainId}`));
    } else {
      console.log(chalk.yellow('⚠️  Could not connect to RPC - will continue anyway'));
    }

    // Gas Token (allow customization even if provided by bridge config)
    if (!chainConfig.gasToken || chainConfig.gasToken.symbol === 'CUSTOM') {
      console.log(chalk.yellow('\nGas Token Information:'));
      
      if (chainConfig.gasToken?.symbol === 'CUSTOM') {
        console.log(chalk.gray('Bridge config detected custom gas token. Please specify details:'));
      }
      
      const useCustomToken = await this.prompt(rl, 
        chalk.cyan('Uses custom gas token?') + chalk.gray(' (y/N): '), 
        { default: chainConfig.gasToken?.symbol === 'CUSTOM' ? 'y' : 'n' }
      );

      if (useCustomToken.toLowerCase().startsWith('y')) {
        if (!chainConfig.gasToken) chainConfig.gasToken = {};
        
        chainConfig.gasToken.symbol = await this.prompt(rl, 
          chalk.cyan('Gas token symbol') + chalk.gray(' (e.g., HUM, WMTX, tHP): '), 
          { required: true }
        );
        chainConfig.gasToken.name = await this.prompt(rl, 
          chalk.cyan('Gas token name') + chalk.gray(' (e.g., Humanity Token, World Mobile Token): '), 
          { required: true }
        );
        chainConfig.gasToken.decimals = parseInt(await this.prompt(rl, 
          chalk.cyan('Gas token decimals') + chalk.gray(' (usually 18): '), 
          { default: '18', validate: this.validateNumber }
        ));
        
        // Preserve address if it was provided by bridge config (don't overwrite)
      } else {
        chainConfig.gasToken = {
          symbol: 'ETH',
          name: 'Ethereum', 
          decimals: 18
        };
      }
    } else {
      console.log(chalk.yellow('\nGas Token Information (from bridge config):'));
      console.log(chalk.gray(`  Using: ${chainConfig.gasToken.symbol} (${chainConfig.gasToken.name})`));
      
      const customizeToken = await this.prompt(rl, 
        chalk.cyan('Customize gas token details?') + chalk.gray(' (y/N): '), 
        { default: 'n' }
      );
      
      if (customizeToken.toLowerCase().startsWith('y')) {
        chainConfig.gasToken.symbol = await this.prompt(rl, 
          chalk.cyan('Gas token symbol') + chalk.gray(` (current: ${chainConfig.gasToken.symbol}): `), 
          { default: chainConfig.gasToken.symbol, required: true }
        );
        chainConfig.gasToken.name = await this.prompt(rl, 
          chalk.cyan('Gas token name') + chalk.gray(` (current: ${chainConfig.gasToken.name}): `), 
          { default: chainConfig.gasToken.name, required: true }
        );
      }
    }

    // L1/Parent Chain RPC (required for all rollup chains)
    console.log(chalk.yellow('\nParent Chain Selection:'));
    console.log(chalk.gray('All rollup chains settle to a parent chain for finality.'));
    console.log(chalk.yellow('\nSupported Parent Chains:'));
    console.log(chalk.gray('  1. eth-mainnet     (Ethereum Mainnet)'));
    console.log(chalk.gray('  2. eth-sepolia     (Ethereum Sepolia Testnet)'));
    console.log(chalk.gray('  3. base-mainnet    (Base Mainnet)'));
    console.log(chalk.gray('  4. base-sepolia    (Base Sepolia Testnet)'));
    console.log(chalk.gray('  5. arb-mainnet     (Arbitrum One)'));
    console.log(chalk.gray('  6. arb-sepolia     (Arbitrum Sepolia Testnet)'));
    console.log(chalk.gray('  7. custom          (Enter custom RPC URL)'));

    const parentChoice = await this.prompt(rl, 
      chalk.cyan('Select parent chain') + chalk.gray(' (1-7): '), 
      { required: true, validate: (choice) => {
        const num = parseInt(choice);
        return (num >= 1 && num <= 7) || 'Please enter a number between 1-7';
      }}
    );

    const parentNetworks = {
      '1': 'eth-mainnet',
      '2': 'eth-sepolia', 
      '3': 'base-mainnet',
      '4': 'base-sepolia',
      '5': 'arb-mainnet',
      '6': 'arb-sepolia'
    };

    if (parentChoice === '7') {
      chainConfig.l1Rpc = await this.prompt(rl, 
        chalk.cyan('Custom L1/Parent chain RPC URL') + chalk.gray(' (e.g., https://your-l1-rpc.com): '), 
        { required: true, validate: this.validateURL }
      );
    } else {
      const networkName = parentNetworks[parentChoice];
      chainConfig.l1Rpc = { alchemy: networkName };
      console.log(chalk.green(`✅ Using ${networkName} as parent chain`));
    }

    // Block time
    chainConfig.blockTime = parseInt(await this.prompt(rl, 
      chalk.cyan('Block time in seconds') + chalk.gray(' (e.g., 2 for most chains): '), 
      { default: '2', validate: this.validateNumber }
    ));

    return chainConfig;
  }



  async detectChainProperties(rpcConfig) {
    try {
      // For detection, we need to resolve the actual RPC URL
      let rpcUrl;
      if (typeof rpcConfig === 'string') {
        rpcUrl = rpcConfig;
      } else if (rpcConfig.alchemy) {
        // Skip detection for Alchemy template since we need API key
        return { error: 'Cannot test Alchemy template without API key - configure .env first' };
      } else if (rpcConfig.template) {
        // Skip detection for template since we need environment variable
        return { error: 'Cannot test template without environment variable - configure .env first' };
      } else {
        return { error: 'Unknown RPC configuration format' };
      }

      const provider = new ethers.JsonRpcProvider(rpcUrl);
      const [chainId, latestBlock] = await Promise.all([
        provider.getNetwork().then(n => n.chainId.toString()),
        provider.getBlockNumber()
      ]);
      return { chainId, latestBlock };
    } catch (error) {
      return { error: error.message };
    }
  }

  async validateAndSaveChain(chainConfig) {
    console.log(chalk.yellow('\n📋 Chain Configuration Summary:'));
    console.log(chalk.gray('──────────────────────────────────'));
    console.log(`ID: ${chainConfig.id}`);
    console.log(`Name: ${chainConfig.name}`);
    console.log(`Stack: ${chainConfig.stack}`);
    console.log(`RPC: ${chainConfig.rpc}`);
    console.log(`Chain ID: ${chainConfig.chainId || 'Unknown'}`);
    console.log(`Gas Token: ${chainConfig.gasToken.symbol}`);
    console.log(`Block Time: ${chainConfig.blockTime}s`);
    if (chainConfig.l1Rpc) {
      console.log(`L1 RPC: ${chainConfig.l1Rpc}`);
    }
    console.log(chalk.gray('──────────────────────────────────'));

    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout
    });

    try {
      const confirm = await this.prompt(rl, 
        chalk.cyan('\nSave this configuration?') + chalk.gray(' (Y/n): '), 
        { default: 'y' }
      );

      if (!confirm.toLowerCase().startsWith('y')) {
        console.log(chalk.yellow('⏹️  Configuration not saved.'));
        return;
      }

      await this.writeChainToConfig(chainConfig);
      
      console.log(chalk.green('\n✅ Chain configuration saved successfully!'));
      console.log(chalk.yellow('\n🎉 You can now monitor your chain:'));
      console.log(chalk.gray(`   rollup status ${chainConfig.id}`));
      console.log(chalk.gray(`   rollup gas ${chainConfig.id}`));
      console.log(chalk.gray(`   rollup fees ${chainConfig.id} --since 24h`));
      console.log('\n');

    } finally {
      rl.close();
    }
  }

  async writeChainToConfig(chainConfig) {
    const configPath = path.join(__dirname, '../config/chains.js');
    let configContent = await fs.readFile(configPath, 'utf8');

    // Build the new chain object
    const newChainObject = this.buildChainConfigObject(chainConfig);
    
    // Find the insertion point - look for user-added chains section first
    let insertionPoint;
    const userSectionMarker = '// USER-ADDED CHAINS';
    const userSectionIndex = configContent.indexOf(userSectionMarker);
    
    if (userSectionIndex !== -1) {
      // Find the end of the chains object (first }; after the chains declaration)
      const chainsObjectStart = configContent.indexOf('const chains = {');
      if (chainsObjectStart === -1) {
        throw new Error('Could not find chains object declaration');
      }
      
      // Find the first }; after the chains object starts - this ends the chains object
      const searchStart = chainsObjectStart + 'const chains = {'.length;
      const searchText = configContent.substring(searchStart);
      const relativeClosingBrace = searchText.indexOf('};');
      
      if (relativeClosingBrace === -1) {
        throw new Error('Could not find closing brace for chains object');
      }
      
      insertionPoint = searchStart + relativeClosingBrace;
    } else {
      // No user section exists, create one before the closing brace
      const chainsObjectStart = configContent.indexOf('const chains = {');
      if (chainsObjectStart === -1) {
        throw new Error('Could not find chains object declaration');
      }
      
      const searchStart = chainsObjectStart + 'const chains = {'.length;
      const searchText = configContent.substring(searchStart);
      const relativeClosingBrace = searchText.indexOf('};');
      
      if (relativeClosingBrace === -1) {
        throw new Error('Could not find closing brace for chains object');
      }
      
      const closingBrace = searchStart + relativeClosingBrace;
      
      // Create the user section header
      const userSectionHeader = `
  // ================================
  // USER-ADDED CHAINS
  // ================================
  // Chains added via 'rollup add-chain' command

`;
      const beforeClosing = configContent.substring(0, closingBrace);
      const afterClosing = configContent.substring(closingBrace);
      configContent = beforeClosing + userSectionHeader + afterClosing;
      
      // Recalculate insertion point after adding the header
      const newChainsStart = configContent.indexOf('const chains = {');
      const newSearchStart = newChainsStart + 'const chains = {'.length;
      const newSearchText = configContent.substring(newSearchStart);
      const newRelativeClosing = newSearchText.indexOf('};');
      insertionPoint = newSearchStart + newRelativeClosing;
    }

    // Insert the new chain configuration
    const beforeInsertion = configContent.substring(0, insertionPoint);
    const afterInsertion = configContent.substring(insertionPoint);
    
    const newContent = beforeInsertion + '\n\n' + newChainObject + ',\n' + afterInsertion;
    
    await fs.writeFile(configPath, newContent, 'utf8');
  }

  buildChainConfigObject(chainConfig) {
    const indent = '  ';
    let config = `${indent}'${chainConfig.id}': {\n`;
    config += `${indent}  name: '${chainConfig.name}',\n`;
    config += `${indent}  stack: '${chainConfig.stack}',\n`;
    config += `${indent}  blockTime: ${chainConfig.blockTime},\n`;
    config += `${indent}  daLayer: '${chainConfig.daLayer || (chainConfig.stack === 'arbitrum' ? 'anytrust' : 'ethereum-l1')}',\n`;
    
    // Handle different RPC configuration formats
    if (typeof chainConfig.rpc === 'string') {
      config += `${indent}  rpc: '${chainConfig.rpc}',\n`;
    } else if (chainConfig.rpc.alchemy) {
      config += `${indent}  rpc: { alchemy: '${chainConfig.rpc.alchemy}' },\n`;
    } else if (chainConfig.rpc.template) {
      config += `${indent}  rpc: {\n`;
      config += `${indent}    template: '${chainConfig.rpc.template}',\n`;
      config += `${indent}    env: '${chainConfig.rpc.env}'\n`;
      config += `${indent}  },\n`;
    }
    
    if (chainConfig.l1Rpc) {
      if (typeof chainConfig.l1Rpc === 'string') {
        config += `${indent}  l1Rpc: '${chainConfig.l1Rpc}',\n`;
      } else if (chainConfig.l1Rpc.alchemy) {
        config += `${indent}  l1Rpc: { alchemy: '${chainConfig.l1Rpc.alchemy}' },\n`;
      }
    }
    
    if (chainConfig.chainId) {
      config += `${indent}  chainId: ${chainConfig.chainId},\n`;
    }
    
    config += `${indent}  gasToken: {\n`;
    config += `${indent}    symbol: '${chainConfig.gasToken.symbol}',\n`;
    config += `${indent}    name: '${chainConfig.gasToken.name}',\n`;
    config += `${indent}    decimals: ${chainConfig.gasToken.decimals}`;
    if (chainConfig.gasToken.address) {
      config += `,\n${indent}    address: '${chainConfig.gasToken.address}'`;
    }
    config += `\n${indent}  },\n`;
    config += `${indent}  contracts: {\n`;
    if (chainConfig.contracts && Object.keys(chainConfig.contracts).length > 0) {
      Object.entries(chainConfig.contracts).forEach(([key, value], index, entries) => {
        const isLast = index === entries.length - 1;
        config += `${indent}    ${key}: '${value}'${isLast ? '' : ','}\n`;
      });
    } else {
      config += `${indent}    // Add contract addresses as needed for vault/bridge monitoring\n`;
    }
    config += `${indent}  }\n`;
    config += `${indent}}`;
    
    return config;
  }

  // Validation functions
  validateChainId(input) {
    if (!/^[a-z0-9-]+$/.test(input)) {
      throw new Error('Chain ID must contain only lowercase letters, numbers, and hyphens');
    }
    return true;
  }

  validateURL(input) {
    try {
      new URL(input);
      return true;
    } catch {
      throw new Error('Invalid URL format');
    }
  }

  validateTemplate(input) {
    if (!input.includes('{{API_KEY}}')) {
      throw new Error('Template must include {{API_KEY}} placeholder');
    }
    try {
      new URL(input.replace('{{API_KEY}}', 'test'));
      return true;
    } catch {
      throw new Error('Invalid URL template format');
    }
  }

  validateNumber(input) {
    if (isNaN(parseInt(input)) || parseInt(input) <= 0) {
      throw new Error('Must be a positive number');
    }
    return true;
  }

  validateStackChoice(input, stacks) {
    const num = parseInt(input);
    if (!isNaN(num) && num >= 1 && num <= stacks.length) {
      return true;
    }
    if (stacks.includes(input)) {
      return true;
    }
    throw new Error(`Invalid stack choice. Use 1-${stacks.length} or stack name`);
  }

  parseStackChoice(input, stacks) {
    const num = parseInt(input);
    if (!isNaN(num)) {
      return stacks[num - 1];
    }
    return input;
  }

  // Prompting utility
  async prompt(rl, question, options = {}) {
    return new Promise((resolve, reject) => {
      rl.question(question, (answer) => {
        const input = options.allowEmpty ? answer : (answer.trim() || options.default || '');
        
        if (options.required && !input) {
          reject(new Error('This field is required'));
          return;
        }

        if (options.validate && input) {
          try {
            options.validate(input);
          } catch (error) {
            reject(error);
            return;
          }
        }

        resolve(input);
      });
    });
  }


}

module.exports = { AddChainCommand };
