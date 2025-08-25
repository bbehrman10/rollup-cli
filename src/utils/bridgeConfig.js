// Utility functions for importing bridge configurations

/**
 * Convert bridge configuration (like from Arbitrum tooling) to our chain format
 * @param {Object} bridgeConfig - Bridge configuration object
 * @returns {Object} Chain configuration for our system
 */
function convertBridgeConfig(bridgeConfig) {
  const { chainInfo, coreContracts, tokenBridgeContracts } = bridgeConfig;
  
  if (!chainInfo || !coreContracts) {
    throw new Error('Invalid bridge config: missing chainInfo or coreContracts');
  }

  // Determine stack type (assume Arbitrum for now)
  const stack = 'arbitrum';
  
  // Extract gas token info
  let gasToken = {
    symbol: 'ETH',
    name: 'Ethereum',
    decimals: 18
  };
  
  if (chainInfo.nativeToken && chainInfo.nativeToken !== '0x0000000000000000000000000000000000000000') {
    // Has custom native token
    gasToken = {
      symbol: 'CUSTOM', // Would need to be provided separately
      name: 'Custom Token',
      decimals: 18,
      address: chainInfo.nativeToken
    };
  }
  
  // Generate chain ID from chain name for use as key
  const chainKey = chainInfo.chainName
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');

  return {
    id: chainKey, // Used as the key in chains.js
    name: chainInfo.chainName,
    stack: stack,
    blockTime: 2, // Default for Arbitrum
    daLayer: 'anytrust', // Default for Arbitrum
    rpc: {
      template: chainInfo.rpcUrl.includes('{{API_KEY}}') 
        ? chainInfo.rpcUrl 
        : `${chainInfo.rpcUrl.replace(/\/(public|v2).*$/, '')}/v2/{{API_KEY}}`,
      env: 'ALCHEMY_API_KEY'
    },
    // l1Rpc should be set manually by user during add-chain flow
    chainId: chainInfo.chainId,
    gasToken: gasToken,
    contracts: {
      inbox: coreContracts.inbox,
      outbox: coreContracts.outbox,
      bridge: coreContracts.bridge,
      rollupCore: coreContracts.rollup,
      sequencerInbox: coreContracts.sequencerInbox,
      challengeManager: coreContracts.challengeManager,
      upgradeExecutor: coreContracts.upgradeExecutor,
      validatorUtils: coreContracts.validatorUtils,
      rollupEventInbox: coreContracts.rollupEventInbox
    }
  };
}

/**
 * Convert bridge config to JSON string for easy copy-paste
 * @param {Object} bridgeConfig - Bridge configuration object
 * @returns {string} Formatted JSON configuration
 */
function convertBridgeConfigToJSON(bridgeConfig) {
  const chainConfig = convertBridgeConfig(bridgeConfig);
  return JSON.stringify(chainConfig, null, 2);
}

/**
 * Extract chain ID from bridge config for use as key
 * @param {Object} bridgeConfig - Bridge configuration object
 * @returns {string} Chain ID suitable for use as key
 */
function extractChainId(bridgeConfig) {
  const chainName = bridgeConfig.chainInfo?.chainName || 'unknown-chain';
  return chainName
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

module.exports = {
  convertBridgeConfig,
  convertBridgeConfigToJSON,
  extractChainId
};
