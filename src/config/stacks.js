// Stack-specific configurations for OP Stack and Arbitrum Nitro only

// DA Layer configurations (simplified)
const DA_LAYERS = {
  'ethereum-l1': {
    name: 'Ethereum L1',
    type: 'onchain',
    description: 'Standard Ethereum L1 calldata + blob storage (EIP-4844)'
  },
  'anytrust': {
    name: 'AnyTrust DAC',
    type: 'committee', 
    committeeSize: 6,
    threshold: 2, // 2-of-6 multisig
    fallbackToL1: true,
    description: 'Arbitrum AnyTrust Data Availability Committee'
  }
};

const STACK_CONFIGS = {
  'op-stack': {
    name: 'OP Stack',
    defaultBlockTime: 2, // seconds - regular block production
    blockBehavior: 'regular',
    defaultDALayer: 'ethereum-l1',
    vaultTypes: ['baseFeeVault', 'l1FeeVault', 'sequencerFeeVault'],
    bridgeContracts: ['optimismPortal', 'l2OutputOracle', 'l1StandardBridge'],
    challengePeriod: 604800, // 7 days in seconds
    featureFlags: {
      hasBaseFeeVault: true,
      hasSequencerFeeVault: true,
      hasL1FeeVault: true,
      hasChallengePeriod: true,
      supportsBatchSubmission: true,
      supportsCustomDA: false
    }
  },
  
  'arbitrum': {
    name: 'Arbitrum Nitro',
    defaultBlockTime: 1, // Fast when active, but irregular
    blockBehavior: 'irregular', // Only produces blocks when needed
    heartbeatInterval: 300, // 5 minutes max between blocks
    fastBlockTime: 0.25, // 250ms when busy
    defaultDALayer: 'ethereum-l1', // Standard L1 or AnyTrust
    vaultTypes: ['networkFeeAccount', 'sequencerFeeVault', 'l1FeeVault'],
    bridgeContracts: ['inbox', 'outbox', 'bridge', 'rollupCore'],
    challengePeriod: 604800, // 7 days in seconds
    featureFlags: {
      hasNetworkFeeAccount: true,
      hasSequencerFeeVault: true,
      hasL1FeeVault: false, // Arbitrum doesn't separate L1 fees
      hasChallengePeriod: true,
      supportsBatchSubmission: true,
      supportsCustomDA: true, // Can use AnyTrust
      supportsAnyTrust: true
    }
  }
};

function getStackConfig(stackType) {
  const config = STACK_CONFIGS[stackType];
  if (!config) {
    throw new Error(`Unknown stack type: ${stackType}. Available: ${Object.keys(STACK_CONFIGS).join(', ')}`);
  }
  return config;
}

function getDALayerConfig(daLayer) {
  const config = DA_LAYERS[daLayer];
  if (!config) {
    throw new Error(`Unknown DA layer: ${daLayer}. Available: ${Object.keys(DA_LAYERS).join(', ')}`);
  }
  return config;
}

function getAllStacks() {
  return Object.keys(STACK_CONFIGS);
}

function getAllDALayers() {
  return Object.keys(DA_LAYERS);
}

module.exports = {
  STACK_CONFIGS,
  DA_LAYERS,
  getStackConfig,
  getDALayerConfig,
  getAllStacks,
  getAllDALayers
};