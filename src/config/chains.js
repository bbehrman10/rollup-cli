const { getStackConfig, getDALayerConfig } = require('./stacks');
require('dotenv').config();

// Helper function to build RPC URLs with API keys from environment
function buildRpcUrl(network, chainName = null) {
  const apiKey = process.env.ALCHEMY_API_KEY;
  
  // Check for network-specific API keys first
  const networkSpecificKey = process.env[`ALCHEMY_API_KEY_${network.toUpperCase()}`];
  const finalApiKey = networkSpecificKey || apiKey;
  
  if (!finalApiKey) {
    throw new Error(`Missing ALCHEMY_API_KEY in environment. Please add to .env file.`);
  }
  
  // Build Alchemy URL
  return `https://${network}.g.alchemy.com/v2/${finalApiKey}`;
}

// Helper to build RPC URL from custom config or template
function resolveRpcUrl(rpcConfig) {
  if (typeof rpcConfig === 'string') {
    // Legacy: direct URL
    return rpcConfig;
  } else if (typeof rpcConfig === 'object') {
    // New: template with environment variable
    if (rpcConfig.template && rpcConfig.env) {
      const apiKey = process.env[rpcConfig.env];
      if (!apiKey) {
        throw new Error(`Missing environment variable: ${rpcConfig.env}`);
      }
      return rpcConfig.template.replace('{{API_KEY}}', apiKey);
    }
    // Alchemy shorthand
    if (rpcConfig.alchemy) {
      return buildRpcUrl(rpcConfig.alchemy);
    }
  }
  
  throw new Error('Invalid RPC configuration');
}

// Minimal chain configurations - users just need RPC and stack type
const chains = {
  'worldchain-mainnet': {
    name: 'World Chain Mainnet',
    stack: 'op-stack',
    blockTime: 2,
    daLayer: 'ethereum-l1',
    rpc: { alchemy: 'worldchain-mainnet' },
    l1Rpc: { alchemy: 'eth-mainnet' },
    chainId: 480,
    gasToken: {
      symbol: 'ETH',
      name: 'Ethereum',
      decimals: 18
    },
    contracts: {
      optimismPortal: '0xbEb5Fc579115071764c7423A4f12eDde41f106Ed',
      l2OutputOracle: '0x19A6d1E9034596196295CF148509796978343c5D',
      l1StandardBridge: '0x99C9fc46f92E8a1c0deC1b1747d010903E884bE1'
    }
  },

  'worldmobilechain-mainnet': {
    name: 'World Mobile Chain Mainnet',
    stack: 'arbitrum',
    blockTime: 2,
    daLayer: 'anytrust',
    rpc: { alchemy: 'worldmobilechain-mainnet' },
    l1Rpc: { alchemy: 'base-mainnet' },
    chainId: 481,
    gasToken: {
      symbol: 'WMTX',
      name: 'World Mobile Token',
      decimals: 18
    },
    contracts: {
      inbox: '0x46EE1145523b58125fF5ed02A8946F748B9735FB',
      outbox: '0xa38d087580480A2266D2e50656bF43a39982c694',
      bridge: '0x249888c93F18f50a0EcA6a29b644F8Fa1Ff7539d',
      rollupCore: '0x6Db7d43375720FFf98A50841ddddc80ACB07d969'
    }
  },
  'worldmobile-testnet': {
    name: 'World Mobile Chain Testnet',
    stack: 'arbitrum',
    blockTime: 2,
    daLayer: 'anytrust',
    rpc: { alchemy: 'worldmobile-testnet' },
    l1Rpc: { alchemy: 'base-sepolia' },
    chainId: 481,
    gasToken: {
      symbol: 'WOMOX',
      name: 'World Mobile Testnet Token',
      decimals: 18
    },
    contracts: {
      inbox: '0xa5099f144FA1ed4A74a6E6dFc6Bb1B4E514FD061',
      outbox: '0x193cc92D190D5d9d593A8b9242449e1f5AA8a678',
      bridge: '0x28C3C1FC243DCCDD5Ae2Aa9081fA01b64D69cD21',
      rollupCore: '0x30FDF7506264aD964067eb1E049C44b00dfd631f'
    }
  },
  'humanity-testnet': {
    name: 'Humanity Testnet',
    stack: 'arbitrum',
    blockTime: 2,
    daLayer: 'anytrust',
    rpc: { alchemy: 'humanity-testnet' },
    l1Rpc: { alchemy: 'eth-sepolia' },
    chainId: 7080969,
    gasToken: {
      symbol: 'tHP',
      name: 'Testnet Humanity Token',
      decimals: 18
    },
    contracts: {
      inbox: '0x5AAa02fa6A405329CAe9b7F6D744f73CB20bFe2e',
      outbox: '0xDE34eC789e300229E6e419aa814452e413CDb69B',
      bridge: '0xA2e0a93Adc142A94C0a0E4e80940298F9c59DeC9',
      rollupCore: '0x1cb092BC61359fcade2d23B10e7C7A98a707B87F'
    }
  },

  // ================================
  // USER-ADDED CHAINS
  // ================================
  // Chains added via 'rollup add-chain' command

  'earnm-sepolia': {
    name: 'EARNM Sepolia',
    stack: 'arbitrum',
    blockTime: 2,
    daLayer: 'anytrust',
    rpc: {
      template: 'https://earnm-sepolia.g.alchemy.com/v2/{{API_KEY}}',
      env: 'ALCHEMY_API_KEY'
    },
    l1Rpc: { alchemy: 'arb-mainnet' },
    chainId: 132766,
    gasToken: {
      symbol: 'EARNM',
      name: 'EarnM Token',
      decimals: 18,
      address: '0x3e62fED35c97145e6B445704B8CE74B2544776A9'
    },
    contracts: {
      inbox: '0x85aCea07726894d8f000DB0a588CEd3a944fF7F6',
      outbox: '0x7b6aB71DB9FbFdb44740D99AF936650245BC5B5D',
      bridge: '0xb18A9eF9005032eA3b564612F125E38CF742B493',
      rollupCore: '0x904B90D5a06205fBF6c7418917B3D538D9E2fFb5',
      sequencerInbox: '0x9F94d152a39B155bA3eB5129e56b6e7FD11f8B4d',
      challengeManager: '0xC72f521cfb0d7c834dB436D66b54C081fafA028a',
      upgradeExecutor: '0x60c62334F0c76444dfC722B360fF9a46F5E2064f',
      validatorUtils: '0x7C100c97a54e2D309a194752Df2f66922A802be3',
      rollupEventInbox: '0x59e6C45BC12924E596439FB23a53355551c85191'
    }
  },
};




function getChainConfig(chainName) {
  let config = chains[chainName];

  // If chain not found, show available chains
  if (!config) {


    if (!config) {
      const availableChains = Object.keys(chains).join(', ');
      throw new Error(
        `Unknown chain: ${chainName}.\n` +
        `Available chains: ${availableChains}\n` +
        `To add a new chain, use: rollup add-chain`
      );
    }
  }

  // Get stack configuration and merge
  const stackConfig = getStackConfig(config.stack);

  // Get DA layer configuration (use chain-specific or stack default)
  const daLayer = config.daLayer || stackConfig.defaultDALayer || 'ethereum-l1';
  const daConfig = getDALayerConfig(daLayer);

  // Resolve RPC URLs from templates or environment variables
  let resolvedRpc;
  let resolvedL1Rpc;
  
  try {
    resolvedRpc = typeof config.rpc === 'string' ? config.rpc : resolveRpcUrl(config.rpc);
  } catch (error) {
    throw new Error(`Failed to resolve RPC URL for ${chainName}: ${error.message}`);
  }
  
  try {
    resolvedL1Rpc = config.l1Rpc ? 
      (typeof config.l1Rpc === 'string' ? config.l1Rpc : resolveRpcUrl(config.l1Rpc)) : 
      null;
  } catch (error) {
    throw new Error(`Failed to resolve L1 RPC URL for ${chainName}: ${error.message}`);
  }

  // Apply stack-based defaults
  const finalConfig = {
    ...config,
    rpc: resolvedRpc,
    l1Rpc: resolvedL1Rpc,
    stackConfig,
    daLayer,
    daConfig,
    blockTime: config.blockTime || stackConfig.defaultBlockTime, // Use chain-specific or stack default
    contracts: getStackDefaultContracts(config.stack, config.contracts || {}),
    alerts: {
      blockInterval: (config.blockTime || stackConfig.defaultBlockTime) * 5, // 5x block time
      vaultBalanceThreshold: 1.0,
      bridgeMessageDelay: stackConfig.challengePeriod || 1800,
      ...config.alerts
    }
  };

  return finalConfig;
}

function getStackDefaultContracts(stackType, userContracts = {}) {
  const { getStackConfig } = require('./stacks');
  const stackConfig = getStackConfig(stackType);
  
  // Common contract addresses across different stack types
  const defaults = {};
  
  if (stackType === 'op-stack') {
    // Standard OP Stack contracts
    defaults.baseFeeVault = userContracts.baseFeeVault || '0x4200000000000000000000000000000000000019';
    defaults.l1FeeVault = userContracts.l1FeeVault || '0x420000000000000000000000000000000000001a';
    defaults.sequencerFeeVault = userContracts.sequencerFeeVault || '0x4200000000000000000000000000000000000011';
    defaults.l2StandardBridge = userContracts.l2StandardBridge || '0x4200000000000000000000000000000000000010';
    defaults.gasPriceOracle = userContracts.gasPriceOracle || '0x420000000000000000000000000000000000000F';
    defaults.l1Block = userContracts.l1Block || '0x4200000000000000000000000000000000000015';
  } else if (stackType === 'arbitrum') {
    // Standard Arbitrum contracts
    defaults.nodeInterface = userContracts.nodeInterface || '0x00000000000000000000000000000000000000C8';
    defaults.arbSys = userContracts.arbSys || '0x0000000000000000000000000000000000000064';
  }
  
  return { ...defaults, ...userContracts };
}

function getAllChains() {
  return Object.keys(chains);
}

function getVaultAddresses(chainConfig) {
  const vaultAddresses = {};
  const contracts = chainConfig.contracts || {};
  const stackConfig = chainConfig.stackConfig;

  // Map vault types based on stack and available contracts
  if (stackConfig.featureFlags.hasBaseFeeVault && contracts.baseFeeVault) {
    vaultAddresses.baseFeeVault = contracts.baseFeeVault;
  }

  if (stackConfig.featureFlags.hasL1FeeVault && contracts.l1FeeVault) {
    vaultAddresses.l1FeeVault = contracts.l1FeeVault;
  }

  if (stackConfig.featureFlags.hasSequencerFeeVault && contracts.sequencerFeeVault) {
    vaultAddresses.sequencerFeeVault = contracts.sequencerFeeVault;
  }

  if (stackConfig.featureFlags.hasNetworkFeeAccount && contracts.networkFeeAccount) {
    vaultAddresses.networkFeeAccount = contracts.networkFeeAccount;
  }

  if (stackConfig.featureFlags.hasFeeVault && contracts.feeVault) {
    vaultAddresses.feeVault = contracts.feeVault;
  }

  return vaultAddresses;
}

module.exports = {
  getChainConfig,
  getAllChains,
  getStackDefaultContracts,
  getVaultAddresses
};