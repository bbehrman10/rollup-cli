const { ethers } = require('ethers');
const dayjs = require('dayjs');
const relativeTime = require('dayjs/plugin/relativeTime');
const duration = require('dayjs/plugin/duration');
const chalk = require('chalk');

dayjs.extend(relativeTime);
dayjs.extend(duration);

// Format token values (ETH, WMTX, etc.)
function formatToken(weiValue, tokenSymbol = 'ETH', decimals = 4) {
  if (!weiValue) return `0 ${tokenSymbol}`;
  const tokenValue = parseFloat(ethers.formatEther(weiValue));
  
  // For very small amounts, use scientific notation or more decimal places
  if (tokenValue > 0 && tokenValue < 0.000001) {
    return `${tokenValue.toExponential(2)} ${tokenSymbol}`;
  } else if (tokenValue > 0 && tokenValue < 0.01) {
    return `${tokenValue.toFixed(8)} ${tokenSymbol}`;
  } else {
    return `${tokenValue.toFixed(decimals)} ${tokenSymbol}`;
  }
}

// Format ETH values (backward compatibility)
function formatEth(weiValue, decimals = 4) {
  if (!weiValue) return '0';
  const ethValue = ethers.formatEther(weiValue);
  return parseFloat(ethValue).toFixed(decimals);
}

// Format gas values
function formatGwei(weiValue, decimals = 2) {
  if (!weiValue) return '0';
  const gweiValue = parseFloat(ethers.formatUnits(weiValue, 'gwei'));
  
  // For very small amounts, use scientific notation or more decimal places
  if (gweiValue > 0 && gweiValue < 0.000001) {
    return gweiValue.toExponential(2);
  } else if (gweiValue > 0 && gweiValue < 0.01) {
    return gweiValue.toFixed(8);
  } else {
    return gweiValue.toFixed(decimals);
  }
}

// Format large numbers with commas
function formatNumber(num) {
  if (typeof num === 'bigint') {
    num = Number(num);
  }
  return num.toLocaleString();
}

// Format timestamps
function formatTimestamp(timestamp) {
  if (typeof timestamp === 'bigint') {
    timestamp = Number(timestamp);
  }
  return dayjs.unix(timestamp).format('YYYY-MM-DD HH:mm:ss');
}

// Format relative time
function formatRelativeTime(timestamp) {
  if (typeof timestamp === 'bigint') {
    timestamp = Number(timestamp);
  }
  return dayjs.unix(timestamp).fromNow();
}

// Format duration in seconds to human readable
function formatDuration(seconds) {
  if (seconds < 60) {
    return `${seconds}s`;
  } else if (seconds < 3600) {
    return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
  } else if (seconds < 86400) {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    return `${hours}h ${minutes}m`;
  } else {
    const days = Math.floor(seconds / 86400);
    const hours = Math.floor((seconds % 86400) / 3600);
    return `${days}d ${hours}h`;
  }
}

// Format percentage
function formatPercentage(value, decimals = 1) {
  return `${(value * 100).toFixed(decimals)}%`;
}

// Parse time period strings like "1h", "24h", "7d"
function parsePeriod(period) {
  const match = period.match(/^(\d+)([hdw])$/);
  if (!match) {
    throw new Error('Invalid period format. Use format like: 1h, 24h, 7d');
  }
  
  const [, amount, unit] = match;
  const multipliers = { h: 3600, d: 86400, w: 604800 };
  return parseInt(amount) * multipliers[unit];
}

// Calculate time range from period
function getTimeRange(period) {
  const seconds = parsePeriod(period);
  const now = Math.floor(Date.now() / 1000);
  return {
    from: now - seconds,
    to: now,
    seconds
  };
}

// Format alerts with colors
function formatAlert(message, level = 'warning') {
  const symbols = {
    warning: '⚠️',
    error: '❌',
    info: 'ℹ️',
    success: '✅'
  };
  
  const colors = {
    warning: chalk.yellow,
    error: chalk.red,
    info: chalk.blue,
    success: chalk.green
  };
  
  return `${symbols[level]} ${colors[level](message)}`;
}

// Format transaction hash with truncation
function formatTxHash(hash, length = 10) {
  if (!hash) return 'N/A';
  return `${hash.slice(0, length)}...`;
}

// Format address with truncation
function formatAddress(address, length = 8) {
  if (!address) return 'N/A';
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

// Calculate TPS from block data
function calculateTPS(blocks) {
  if (!blocks || blocks.length < 2) return 0;
  
  let totalTxs = 0;
  let timeSpan = 0;
  
  for (const block of blocks) {
    totalTxs += block.transactions ? block.transactions.length : 0;
  }
  
  // Calculate time span between first and last block
  const sortedBlocks = blocks.sort((a, b) => Number(a.timestamp) - Number(b.timestamp));
  timeSpan = Number(sortedBlocks[sortedBlocks.length - 1].timestamp) - Number(sortedBlocks[0].timestamp);
  
  return timeSpan > 0 ? totalTxs / timeSpan : 0;
}

// Calculate empty block percentage
// 
// Returns the percentage of blocks that contain zero transactions.
// 
// IMPORTANT NOTES:
// - OP Stack chains: Regular 2s block production, may have empty blocks during low activity
// - Arbitrum chains: Only produce blocks when there are transactions (or 5min heartbeat)
//   This means Arbitrum chains typically have 0% empty blocks by design
// - Some chains include automatic system transactions, reducing empty block likelihood
// 
// A 0% result is NORMAL and CORRECT for many rollup chains, especially Arbitrum.
function calculateEmptyBlockPercentage(blocks) {
  if (!blocks || blocks.length === 0) return 0;
  
  const emptyBlocks = blocks.filter(block => {
    // A block is considered empty if:
    // 1. It has no transactions field, OR
    // 2. The transactions field is null/undefined, OR  
    // 3. The transactions array is empty
    if (!block.transactions) return true;
    if (!Array.isArray(block.transactions)) return true;
    return block.transactions.length === 0;
  }).length;
  
  return emptyBlocks / blocks.length;
}

// Calculate average block time
function calculateAverageBlockTime(blocks) {
  if (!blocks || blocks.length < 2) return 0;
  
  const sortedBlocks = blocks.sort((a, b) => Number(a.timestamp) - Number(b.timestamp));
  let totalTimeDiff = 0;
  
  for (let i = 1; i < sortedBlocks.length; i++) {
    totalTimeDiff += Number(sortedBlocks[i].timestamp) - Number(sortedBlocks[i - 1].timestamp);
  }
  
  return totalTimeDiff / (sortedBlocks.length - 1);
}

module.exports = {
  formatToken,
  formatEth,
  formatGwei,
  formatNumber,
  formatTimestamp,
  formatRelativeTime,
  formatDuration,
  formatPercentage,
  parsePeriod,
  getTimeRange,
  formatAlert,
  formatTxHash,
  formatAddress,
  calculateTPS,
  calculateEmptyBlockPercentage,
  calculateAverageBlockTime
};
