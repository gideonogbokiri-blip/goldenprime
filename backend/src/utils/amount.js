// Normalizes a money/crypto amount coming from a request body.
// Rejects NaN, Infinity, empty strings and non-numeric values so a bad
// request can never write NaN into a wallet balance.
function parseAmount(value, { field = 'amount', max = Number.MAX_SAFE_INTEGER } = {}) {
  const n = typeof value === 'number' ? value : Number(String(value ?? '').trim());
  if (!Number.isFinite(n) || n <= 0 || n > max) {
    throw Object.assign(new Error(`Invalid ${field}`), { status: 400 });
  }
  return n;
}

// Wallet balances are stored as decimals; keep 8 places to avoid float drift
// (0.1 + 0.2 = 0.30000000000000004) from piling up over many transactions.
function roundBalance(n) {
  return Math.round(n * 1e8) / 1e8;
}

module.exports = { parseAmount, roundBalance };
