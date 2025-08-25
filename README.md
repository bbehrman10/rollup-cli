# Rollup Devtools

A standalone CLI tool to give rollup operators clear visibility into their chain health and economics. It sits between Blockscout (too shallow) and Grafana (too heavy).
All data is collected directly via RPC calls with batching, robust error handling, and support for any rollup chain.

## 🚀 Quick Start

```bash
# Add your chain interactively
npm install
node bin/rollup.js add-chain --interactive

# Monitor chain health  
node bin/rollup.js overview my-chain-mainnet

# Check specific metrics
node bin/rollup.js status my-chain-mainnet
node bin/rollup.js fees my-chain-mainnet --since 24h
```

## Installation

```bash
npm install
```

## Commands

### Overview Command (Recommended)
Runs a complete health check across all monitoring categories.

```bash
node bin/rollup.js overview worldchain-mainnet
node bin/rollup.js overview my-chain-mainnet --since 7d
```

### Add Chain Command
Interactive setup wizard to add new chains for monitoring.

```bash
# Interactive guided setup (saves to config permanently)
node bin/rollup.js add-chain --interactive

# Show instructions for manual setup
node bin/rollup.js add-chain
```

### Individual Commands

#### Status - Chain Health Monitoring

**What it calculates:**
- **Block Production Health**: Fetches latest, safe, and finalized block numbers with timestamps
- **Block Timing Analysis**: Calculates time since last block production
- **Empty Block Detection**: Analyzes last 100 blocks to calculate percentage with zero transactions
- **Stack-Aware Alerting**: Different thresholds for OP Stack (20% empty blocks) vs Arbitrum (5% empty blocks)

**Technical Implementation:**
```javascript
// Data sources
const [latestBlock, safeBlock, finalizedBlock] = await Promise.all([
  client.getBlock('latest'),
  client.getBlock('safe'),      // May be null on some chains
  client.getBlock('finalized')  // May be null on some chains  
]);

// Empty block calculation
const emptyBlocks = recentBlocks.filter(block => 
  !block.transactions || block.transactions.length === 0
).length;
const emptyBlockPercentage = emptyBlocks / recentBlocks.length;

// Alerts triggered when:
// - No new block for > 5x expected block time
// - Empty block rate exceeds stack-specific thresholds
// - Irregular block timing detected (max > 3x average)
```

**Usage:**
```bash
node bin/rollup.js status worldchain-mainnet
node bin/rollup.js status worldchain-mainnet --watch  # Refresh every 10 seconds
```

---

#### Fees - L2 Revenue Analysis

**What it calculates:**
- **Base Fees**: `Σ(block.baseFeePerGas × block.gasUsed)` across all blocks in period
- **Priority Fees**: `Σ(tx.maxPriorityFeePerGas × tx.gasLimit)` estimated from transaction data
- **Total L2 Revenue**: Base fees + Priority fees in native gas token
- **Transaction Metrics**: Average fee per transaction, gas utilization rates

**Technical Implementation:**
```javascript
// Memory-efficient chunked processing
const chunkSize = this.getOptimalChunkSize(totalBlocks); // 2k-5k blocks/chunk
const blocks = await client.getBlockRange(chunkStart, chunkEnd, true); // With full tx data

// Base fee calculation (exact)
totalBaseFees += block.baseFeePerGas * block.gasUsed;

// Priority fee estimation (faster than receipt lookups)
for (const tx of block.transactions) {
  if (tx.maxPriorityFeePerGas && tx.gasLimit) {
    estimatedPriorityFee += tx.maxPriorityFeePerGas * tx.gasLimit; // Uses gasLimit not actual gasUsed
  }
}

// Data quality tracking
successRate = (totalChunks - failedChunks) / totalChunks * 100;
```

**Data Quality Features:**
- Chunk failure tracking with success rate reporting
- Warning when data incomplete due to RPC failures
- Memory management with garbage collection between chunks

**Usage:**
```bash
node bin/rollup.js fees worldchain-mainnet --since 7d
node bin/rollup.js fees worldmobilechain-mainnet --since 24h
```

---

#### Vaults - Fee Collection Monitoring

**What it calculates:**
- **Vault Balances**: Current native token balances in fee collection contracts
- **Withdrawal History**: Recent withdrawals from vault contracts via event logs
- **Vault Discovery**: Automatic detection of vault addresses per rollup stack

**Technical Implementation:**

**OP Stack Vaults (Standard Addresses):**
```javascript
const vaultTypes = {
  baseFeeVault: '0x4200000000000000000000000000000000000019',     // EIP-1559 base fees
  l1FeeVault: '0x420000000000000000000000000000000000001a',       // L1 data availability costs  
  sequencerFeeVault: '0x4200000000000000000000000000000000000011' // Priority fees to sequencer
};
```

**Arbitrum Vaults (Dynamic Discovery):**
```javascript
// Call ArbSys contract for dynamic vault discovery
const arbSysAddress = '0x0000000000000000000000000000000000000064';
const infraFeeAccount = await client.callContract(arbSysAddress, 'getInfraFeeAccount()');
const networkFeeAccount = await client.callContract(arbSysAddress, 'getNetworkFeeAccount()');

// No hardcoded addresses - works with any Arbitrum chain
```

**Withdrawal Detection:**
- Monitors `Withdrawal` events from vault contracts
- Calculates time since last withdrawal per vault
- Shows withdrawal amounts and recipient addresses

**Usage:**
```bash
node bin/rollup.js vaults worldchain-mainnet
node bin/rollup.js vaults worldmobilechain-mainnet
```

---

#### Bridge - Cross-Chain Message Analysis

**What it calculates:**
- **Message Counts**: Deposits (L1→L2) and withdrawals (L2→L1) over time period
- **Finalization Delays**: Time between message initiation and finalization
- **Pending Messages**: Count and age of unfinalized messages
- **Bridge Health**: Average processing times and failure rates

**Technical Implementation:**

**OP Stack Bridge Detection:**
```javascript
// Standard OP Stack contracts
const contracts = {
  optimismPortal: config.contracts.optimismPortal,     // L1 deposits/withdrawals
  l2OutputOracle: config.contracts.l2OutputOracle,    // L2 state root submissions
  l1StandardBridge: config.contracts.l1StandardBridge // Token transfers
};

// Event signatures
const events = {
  deposits: 'TransactionDeposited(address,address,uint256,bytes)',
  withdrawals: 'WithdrawalFinalized(bytes32,bool)',
  stateRoots: 'OutputProposed(bytes32,uint256,uint256,uint256)'
};
```

**Arbitrum Bridge Detection (Multi-Tier):**
```javascript
// Tier 1: Chain-specific custom events (if configured)
// Tier 2: Standard Arbitrum events
const arbitrumEvents = {
  deposits: 'InboxMessageDelivered(uint256,bytes)',
  withdrawals: 'SendRootUpdated(bytes32,bytes32)',
  retryable: 'RedeemScheduled(bytes32,bytes32,uint256,uint256)'
};

// Tier 3: Auto-discovery for unusual chains
// Tier 4: Fallback compatibility mode
```

**Message Lifecycle Tracking:**
- Tracks messages from submission to finalization
- Calculates challenge period delays (7 days for OP Stack)
- Identifies stuck or failed messages
- Shows economic impact of delayed finalization

**Usage:**
```bash
node bin/rollup.js bridge worldchain-mainnet  
node bin/rollup.js bridge worldmobilechain-mainnet
```

---

#### Gas - Real-Time Gas Price Analysis

**What it calculates:**
- **L2 Gas Prices**: Current baseFeePerGas + priorityFee from latest block
- **L1 Gas Costs**: Parent chain gas prices for data availability costs
- **Gas Utilization**: Current block gas usage vs gas limit
- **Historical Trends**: Recent gas price movements and spikes

**Technical Implementation:**

**L2 Gas Price Detection:**
```javascript
// Current L2 pricing
const latestBlock = await client.getBlock('latest');
const currentBaseFee = latestBlock.baseFeePerGas;
const gasUtilization = Number(latestBlock.gasUsed) / Number(latestBlock.gasLimit);

// Priority fee estimation from recent transactions
const feeHistory = await client.getFeeHistory(20, 'latest', [25, 50, 75]); // Percentiles
```

**L1 Data Availability Costs:**
```javascript
// OP Stack: Direct L1 calls
const l1GasPrice = await l1Client.getFeeData();

// Arbitrum: ArbGasInfo precompile
const arbGasInfoAddress = '0x000000000000000000000000000000000000006C';
const l1BaseFee = await client.callContract(arbGasInfoAddress, 'getL1BaseFeeEstimate()');
const currentL1GasFees = await client.callContract(arbGasInfoAddress, 'getCurrentTxL1GasFees()');
```

**Economic Analysis:**
- Estimates L1 data costs per transaction
- Compares L2 revenue vs L1 posting costs
- Identifies unprofitable gas price periods
- Stack-specific cost models (OP Stack vs Arbitrum)

**Usage:**
```bash
node bin/rollup.js gas worldchain-mainnet
node bin/rollup.js gas humanity-testnet
```

---

#### Stats - Transaction Pattern Analysis

**What it calculates:**
- **Accurate TPS**: Real transactions per second using precise block timestamps
- **Contract Activity**: Top contracts by transaction volume and gas consumption  
- **Transaction Types**: Distribution of contract calls vs transfers vs failed transactions
- **Network Utilization**: Gas usage patterns and capacity analysis

**Technical Implementation:**

**Time-Based TPS Calculation:**
```javascript
// Use actual block timestamps, not estimated block times
const timeSpan = Number(lastBlock.timestamp) - Number(firstBlock.timestamp);
const totalTransactions = blocks.reduce((sum, block) => sum + block.transactions.length, 0);
const accurateTPS = totalTransactions / timeSpan; // Real TPS, not theoretical

// Different from "blocks per second * average txs per block"
```

**Contract Intelligence:**
```javascript
const contractInteractions = new Map();

for (const tx of block.transactions) {
  if (tx.to && tx.data && tx.data !== '0x') {
    // Contract interaction detected
    contractInteractions.set(tx.to, {
      txCount: (contractInteractions.get(tx.to)?.txCount || 0) + 1,
      gasUsed: (contractInteractions.get(tx.to)?.gasUsed || 0) + Number(tx.gasLimit)
    });
  }
}

// Rank by transaction volume and gas consumption
```

**Empty Block Analysis (Stack-Aware):**
```javascript
// OP Stack: Regular 2s blocks, may be empty during low activity  
// Arbitrum: Only produces blocks when needed (0% empty is normal)
const emptyBlockPercentage = blocks.filter(b => b.transactions.length === 0).length / blocks.length;

// Context-aware interpretation:
// - OP Stack: >20% empty blocks may indicate low activity
// - Arbitrum: 0% empty blocks is expected and healthy
```

**Usage:**
```bash
node bin/rollup.js stats worldchain-mainnet --since 24h
node bin/rollup.js stats worldmobilechain-mainnet --since 1h
```

---

#### List - Chain Registry

**What it shows:**
- All configured chains with their stack types and status
- Rollup stack capabilities and feature flags
- Quick reference for supported networks

**Usage:**
```bash
node bin/rollup.js list
node bin/rollup.js list --by-stack
```


## Supported Chains

### Pre-configured Chains
- **worldchain-mainnet**: World Chain Mainnet (OP Stack, ETH gas token)
- **worldmobilechain-mainnet**: World Mobile Chain Mainnet (Arbitrum Nitro, WMTX gas token)  
- **worldmobile-testnet**: World Mobile Chain Testnet (Arbitrum Nitro, WOMOX gas token)
- **humanity-testnet**: Humanity Testnet (Arbitrum Nitro, tHP gas token)

### Universal Chain Support
Any rollup chain can be monitored by adding it to the configuration:
- **Interactive setup**: `rollup add-chain --interactive` (recommended - saves permanently)
- **Manual configuration**: Edit `src/config/chains.js` directly (advanced users)

## Adding New Chains

### Option 1: Interactive Setup (Recommended) 🚀

```bash
node bin/rollup.js add-chain --interactive
```

**Features:**
- ✅ Guided step-by-step prompts  
- ✅ Automatic RPC validation and chain detection
- ✅ Smart defaults (ETH gas token, 2s block time)
- ✅ Saves permanently to config file
- ✅ No technical knowledge required

**Example flow:**
```
🚀 Add New Rollup Chain - Interactive Setup

Chain ID/Name (e.g., my-chain-mainnet): awesome-chain
Display Name (e.g., My Chain Mainnet): Awesome Chain
Stack Type (enter number or name): 1
RPC type (1=Alchemy template, 2=Custom URL): 1
Alchemy network name (e.g., worldchain-mainnet): awesome-chain-mainnet

🔍 Testing RPC connection and detecting chain properties...
✅ RPC connection successful (using ALCHEMY_API_KEY from .env)
   Detected chain ID: 1234567
   Latest block: 8,291,543
```

### Option 2: Manual Configuration

For advanced users, edit `src/config/chains.js`. **Never put API keys directly in config files** - always use environment variables:

```javascript
'your-chain': {
  name: 'Your Chain Name',
  stack: 'op-stack', // or 'arbitrum'
  blockTime: 2, // seconds per block
  rpc: { alchemy: 'your-chain-mainnet' }, // Uses ALCHEMY_API_KEY from .env
  l1Rpc: { alchemy: 'eth-mainnet' }, // Uses ALCHEMY_API_KEY from .env
  chainId: 123,
  gasToken: {
    symbol: 'ETH', // or custom token
    name: 'Ethereum', 
    decimals: 18
  },
  contracts: {
    // Add specific contract addresses for vault/bridge monitoring
  }
}
```

**Alternative template format for custom networks:**
```javascript
'your-chain': {
  // ... other config ...
  rpc: {
    template: 'https://your-custom-network.g.alchemy.com/v2/{{API_KEY}}',
    env: 'ALCHEMY_API_KEY'
  },
  l1Rpc: { alchemy: 'eth-mainnet' }
}
```

**Environment setup (.env file):**
```bash
# Never commit this file to git!
ALCHEMY_API_KEY=your_actual_api_key_here
```

## Data Sources & RPC Implementation

All data is collected directly from blockchain nodes via optimized RPC calls. No external APIs or indexers required.

### Core RPC Methods Used

**Block Data Collection:**
```javascript
// Latest block information
eth_blockNumber                    // Get current block height
eth_getBlockByNumber('latest')     // Latest block with metadata
eth_getBlockByNumber('safe')       // Safe block (if supported)
eth_getBlockByNumber('finalized')  // Finalized block (if supported)

// Historical block data (batched for efficiency)
eth_getBlockByNumber(0x123abc, true)  // Block with full transaction data
// Batched: 200-5000 blocks per HTTP request depending on chunk size
```

**Transaction & Fee Analysis:**
```javascript
// Fee calculations
eth_feeHistory(blockCount, 'latest', [25, 50, 75])  // Gas price percentiles
eth_getBlockReceipts(blockNumber)                   // All receipts in block (fallback to individual)

// Individual transaction data (when needed)
eth_getTransactionReceipt(txHash)                   // Actual gas used
// Note: Priority fees estimated from tx.maxPriorityFeePerGas × tx.gasLimit for speed
```

**Contract Interactions:**
```javascript
// Vault balance monitoring  
eth_getBalance(vaultAddress, 'latest')              // Current vault balance

// Arbitrum vault discovery
eth_call({
  to: '0x0000000000000000000000000000000000000064',  // ArbSys precompile
  data: '0x...'  // getInfraFeeAccount() or getNetworkFeeAccount()
}, 'latest')

// Arbitrum L1 pricing
eth_call({
  to: '0x000000000000000000000000000000000000006C',  // ArbGasInfo precompile  
  data: '0x...'  // getL1BaseFeeEstimate() or getCurrentTxL1GasFees()
}, 'latest')
```

**Event Log Queries:**
```javascript
// Bridge message detection
eth_getLogs({
  fromBlock: '0x123abc',
  toBlock: 'latest',
  address: [contractAddress],
  topics: [eventSignature]
})

// Withdrawal monitoring
eth_getLogs({
  fromBlock: recentBlock,
  toBlock: 'latest', 
  address: vaultAddresses,
  topics: ['0x...']  // Withdrawal event signature
})
```

### L1/Parent Chain RPC Calls

**OP Stack Parent Chain:**
```javascript
// Parent chain can be Ethereum L1, Base L2, Arbitrum One, etc.
// Same RPC interface regardless of parent chain type
eth_gasPrice                       // Current parent chain gas price
eth_getBlockByNumber('latest')     // Parent chain block for timing analysis
eth_feeHistory(20, 'latest', [])   // Parent chain base fee trends

// Parent chain bridge contract monitoring
eth_getLogs({
  address: optimismPortalAddress,   // Parent chain deposit/withdrawal events
  topics: depositEventSignature
})
```

**Arbitrum Parent Chain:**
```javascript
// Parent chain can be Ethereum L1, Base L2, Arbitrum One, etc.
// Same RPC interface regardless of parent chain type
eth_gasPrice                       // Parent chain gas cost
eth_getBlockByNumber('latest')     // Parent chain block timing
```

### Performance Optimizations

**JSON-RPC Batching:**
```javascript
// Single HTTP request with multiple RPC calls
[
  {"jsonrpc":"2.0","method":"eth_getBlockByNumber","params":["0x123"],"id":1},
  {"jsonrpc":"2.0","method":"eth_getBlockByNumber","params":["0x124"],"id":2},
  // ... up to 200 blocks per batch
]

// 10-50x faster than individual requests
// Respects rate limits and prevents overwhelming nodes
```

**Memory Management:**
- Chunked processing prevents heap overflow on large time ranges
- Dynamic chunk sizing based on data complexity (2k-5k blocks/chunk)
- Garbage collection between chunks with fallbacks for non-`--expose-gc` environments

**Error Handling:**
- Graceful fallbacks when batch RPC not supported
- Individual request fallback when batch fails
- Partial data display when some chunks fail
- Success rate tracking and data quality warnings

**Rate Limiting:**
- 200ms delays between large chunk requests
- Exponential backoff on RPC failures
- Configurable timeouts (30s for large batches)

### Data Accuracy & Validation

**Block Data Integrity:**
- Sorts blocks by number to ensure chronological order
- Validates block parent hashes for chain continuity
- Handles reorgs by re-fetching recent blocks

**Fee Calculation Precision:**
- Base fees: Exact calculation using `baseFeePerGas × gasUsed`
- Priority fees: Estimated using `maxPriorityFeePerGas × gasLimit` (faster than receipts)
- Multi-token support with proper decimal handling

**Stack-Specific Adaptations:**
- OP Stack: Regular 2-second block intervals with predictable patterns
- Arbitrum: Irregular block timing (250ms-5min) with heartbeat logic
- Custom gas tokens: Automatic detection and formatting

## Features

### ⚠️ Smart Alerts

The tool automatically generates alerts for:

- **Chain Health**: No new blocks for extended periods (configurable thresholds)
- **Vault Balances**: Low vault balances below thresholds (1 ETH/gas token equivalent)
- **Bridge Issues**: Old pending messages or high finalization delays  
- **Gas Issues**: High gas utilization or unusual fee spikes
- **Transaction Failures**: High failure rates or unusual error patterns

### 📊 Advanced Analytics

- **Accurate TPS**: Real transactions per second using precise time-based block ranges
- **Fee Profitability**: L2 revenue vs estimated L1 posting costs  
- **Contract Intelligence**: Top contracts by transaction volume and gas consumption
- **Gas Efficiency**: Block utilization trends and fee optimization insights
- **Multi-Token Support**: Native support for ETH, WMTX, tHP, and any custom gas token
- **Failure Analysis**: Transaction failure patterns and common revert reasons

### 🎯 Accuracy & Performance

- **Precise Data**: Uses actual on-chain data via RPC calls (no estimates)
- **Universal Stack Support**: OP Stack and Arbitrum Nitro with auto-detection
- **Smart Block Ranges**: Chain-specific block times for accurate time periods
- **Optimized Fetching**: Dynamic JSON-RPC batching with memory management
- **Robust Error Handling**: Graceful fallbacks and comprehensive validation
- **Memory Efficient**: Chunked processing for large block ranges (60k+ blocks)

### 🏗️ Rollup Stack Intelligence

#### OP Stack Support
- Regular 2-second block production
- Standard vault types with automatic discovery
- L1 bridge contract integration (OptimismPortal, L2OutputOracle)
- Standard event signatures for bridge monitoring

#### Arbitrum Nitro Support  
- Irregular block production (250ms-5min heartbeat) handled correctly
- **Dynamic vault discovery** via ArbSys contract calls (no hardcoded addresses)
- **Generic bridge detection** with multi-tier event discovery:
  1. Chain-specific custom events (if configured)
  2. Standard Arbitrum events (`InboxMessageDelivered`, `SendRootUpdated`)
  3. Auto-discovery for unusual chains
  4. Fallback compatibility
- Parent chain awareness (Ethereum L1, Base L2, etc.)

### 📏 Smart Block Range Strategy

Instead of unreliable estimates, uses **chain-specific block times** for precise time periods:

```javascript
// Example: 24 hours = exactly 24 hours of blocks
const blockTime = config.blockTime; // 2s for most chains
const blocks24h = Math.floor(86400 / blockTime); // 43,200 blocks for 2s chains
```

## Roadmap (subject to change)

### v0.1 ✅ Core Monitoring
- ✅ CLI commands: status, fees, vaults, bridge, gas, stats, list, overview
- ✅ **Interactive chain setup** (`add-chain --interactive`)
- ✅ **Smart block ranges** using chain-specific block times
- ✅ **Memory-optimized** processing for large datasets (60k+ blocks)
- ✅ **Generic Arbitrum bridge detection** (works with any Arbitrum chain)
- ✅ **Dynamic vault discovery** for Arbitrum chains
- ✅ **Multi-token support** (ETH, WMTX, tHP, any custom token)
- ✅ **Robust error handling** with data quality tracking
- ✅ **Production reliability** fixes (memory leaks, watch mode, duplicates)
- ✅ **Comprehensive documentation** with technical implementation details

### v0.2 🎯 Enhanced Analysis (Next)
- [ ] **Transaction failure analysis** command (`rollup failures`)
- [ ] **Health scoring** system (`rollup health`)
- [ ] **Trending analysis** (`rollup trends`) 
- [ ] **Report export** (Markdown/JSON formats)
- [ ] **Input validation** and better error messages
- [ ] Optional SQLite for historical data retention

### v1.0 🚀 Professional Platform (Future)
- [ ] **Web dashboard** with real-time monitoring
- [ ] **Alerting system** (webhooks, email, Slack)
- [ ] **Historical charts** and trend analysis
- [ ] **Multi-chain comparison** features
- [ ] **Advanced contract analysis** (code verification, security scoring)

## Development

### Project Structure

```
rollup-stats/
├── bin/rollup.js              # CLI entry point with all commands
├── src/
│   ├── commands/              # Command implementations
│   │   ├── status.js          # Chain status (blocks, timing)
│   │   ├── fees.js            # Fee analysis with chunked processing
│   │   ├── vaults.js          # Vault monitoring with auto-discovery
│   │   ├── bridge.js          # Bridge monitoring with generic detection
│   │   ├── gas.js             # Gas price analysis
│   │   ├── stats.js           # TPS and transaction analytics  
│   │   ├── list.js            # Chain listing
│   │   ├── add-chain.js       # Interactive chain setup wizard
│   │   └── overview.js        # Complete health check runner
│   ├── client/
│   │   └── rpc.js            # RPC client with dynamic batching
│   ├── config/
│   │   ├── chains.js         # Chain configurations (auto-updated)
│   │   └── stacks.js         # Stack type definitions  
│   └── utils/
│       └── formatting.js    # Utility functions for display
├── package.json
└── README.md
```


## Stack Support

### OP Stack Chains
- **Block Production**: Regular 2-second blocks
- **Vault Discovery**: Standard vault types (baseFeeVault, l1FeeVault, sequencerFeeVault)
- **Bridge Monitoring**: OptimismPortal and L2OutputOracle integration
- **Event Detection**: Standard Optimism event signatures

### Arbitrum Nitro Chains  
- **Block Production**: Irregular (250ms when active, up to 5min heartbeat)
- **Vault Discovery**: Dynamic via ArbSys contract calls (`0x000000000000000000000000000000000000006b`)
- **Bridge Monitoring**: Multi-tier event detection system
- **Event Detection**: Auto-discovery with fallbacks (`InboxMessageDelivered`, `SendRootUpdated`)

### Universal Features
- **Gas Tokens**: ETH, WMTX, tHP, and any custom ERC-20 token
- **Data Availability**: Standard L1, AnyTrust, blob storage  
- **Time Periods**: Accurate using chain-specific block times
- **Custom Chains**: Add any rollup via interactive setup or manual configuration
