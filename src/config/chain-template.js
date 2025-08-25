// Template for adding new chains to the configuration
// Copy this template and modify for your chain

const CHAIN_TEMPLATE = {
  'your-chain-name': {
    name: 'Your Chain Display Name',
    stack: 'op-stack', // or 'arbitrum', 'polygon-cdk', 'zksync'
    rpc: 'https://your-chain-rpc-endpoint.com',
    l1Chain: 'eth-mainnet', // or 'eth-sepolia', etc.
    l1Rpc: 'https://eth-mainnet.g.alchemy.com/v2/your-key',
    chainId: 12345, // Your chain's numeric ID
    
    contracts: {
      // OP Stack contracts (use these for OP Stack chains)
      baseFeeVault: '0x4200000000000000000000000000000000000019',
      l1FeeVault: '0x420000000000000000000000000000000000001a',
      sequencerFeeVault: '0x4200000000000000000000000000000000000011',
      optimismPortal: '0x...',
      l2OutputOracle: '0x...',
      l1StandardBridge: '0x...',
      
      // Arbitrum contracts (use these for Arbitrum chains)
      // networkFeeAccount: '0x...',
      // sequencerFeeVault: '0x...',
      // inbox: '0x...',
      // outbox: '0x...',
      // bridge: '0x...',
      // rollupCore: '0x...',
      
      // Polygon CDK contracts (use these for Polygon CDK chains)
      // feeVault: '0x...',
      // polygonZkEVMBridge: '0x...',
      
      // Additional chain-specific contracts
      gasPriceOracle: '0x420000000000000000000000000000000000000F',
      l1Block: '0x4200000000000000000000000000000000000015'
    },
    
    alerts: {
      blockInterval: 12, // Max seconds between blocks before alert
      vaultBalanceThreshold: 1.0, // ETH threshold for vault balance alerts
      bridgeMessageDelay: 604800 // Max seconds for bridge message before alert (7 days default)
    }
  }
};

// Instructions for adding a new chain:
//
// 1. Copy the template above
// 2. Replace 'your-chain-name' with your chain's identifier (lowercase, hyphens)
// 3. Update all the fields with your chain's actual values
// 4. Choose the correct stack type ('op-stack', 'arbitrum', 'polygon-cdk', 'zksync')
// 5. Fill in the correct contract addresses for your stack type
// 6. Adjust alert thresholds as needed
// 7. Add your configuration to the chains object in chains.js
//
// Contract addresses to find:
//
// For OP Stack chains:
// - Check the chain's documentation or block explorer
// - Standard addresses are often the same across OP Stack chains
// - Portal and Oracle addresses are usually chain-specific
//
// For Arbitrum chains:
// - Look for the chain's deployment on L1 Ethereum
// - Inbox/Outbox addresses are specific to each Arbitrum chain
// - Check Arbitrum's documentation for your specific chain
//
// For Polygon CDK chains:
// - Check Polygon's documentation
// - Bridge addresses are typically provided in deployment info
//
// Common places to find contract addresses:
// - Chain documentation
// - Block explorers (Etherscan, etc.)
// - GitHub repositories
// - Chain's official deployment info

module.exports = {
  CHAIN_TEMPLATE
};
