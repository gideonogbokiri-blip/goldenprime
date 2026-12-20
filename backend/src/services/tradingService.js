const Wallet = require('../models/Wallet');
const Transaction = require('../models/Transaction');
const cryptoService = require('./cryptoService');
const { parseAmount } = require('../utils/amount');

async function buyCrypto(userId, coinId, usdAmount) {
  const usd = parseAmount(usdAmount, { field: 'amount' });

  const prices = await cryptoService.getPrices();
  const coin = prices.find((c) => c.id === coinId);
  if (!coin) throw Object.assign(new Error('Unsupported cryptocurrency'), { status: 400 });
  if (!coin.price || coin.price <= 0) throw Object.assign(new Error('Price unavailable for this coin'), { status: 400 });

  const cryptoAmount = usd / coin.price;

  // Debit atomically so concurrent buys can't spend the same dollars twice.
  const debited = await Wallet.tryDebit(userId, 'USD', usd);
  if (!debited) {
    throw Object.assign(new Error('Insufficient USD balance. Deposit funds first.'), { status: 400 });
  }

  try {
    await Wallet.updateBalance(userId, coin.symbol, cryptoAmount);
  } catch (err) {
    await Wallet.updateBalance(userId, 'USD', usd).catch(() => {}); // refund
    throw err;
  }

  const tx = await Transaction.create({
    userId,
    type: 'buy',
    currency: coin.symbol,
    amount: cryptoAmount,
    usdValue: usd,
    status: 'completed',
    metadata: { coinId, coinName: coin.name, priceAtPurchase: coin.price },
  });

  return {
    transaction: tx,
    coin: coin.name,
    symbol: coin.symbol,
    cryptoAmount,
    usdSpent: usd,
    priceAtPurchase: coin.price,
  };
}

async function sellCrypto(userId, coinId, cryptoAmount) {
  const amount = parseAmount(cryptoAmount, { field: 'amount' });

  const prices = await cryptoService.getPrices();
  const coin = prices.find((c) => c.id === coinId);
  if (!coin) throw Object.assign(new Error('Unsupported cryptocurrency'), { status: 400 });
  if (!coin.price || coin.price <= 0) throw Object.assign(new Error('Price unavailable for this coin'), { status: 400 });

  const usdValue = amount * coin.price;

  const debited = await Wallet.tryDebit(userId, coin.symbol, amount);
  if (!debited) {
    throw Object.assign(new Error(`Insufficient ${coin.symbol} balance`), { status: 400 });
  }

  try {
    await Wallet.updateBalance(userId, 'USD', usdValue);
  } catch (err) {
    await Wallet.updateBalance(userId, coin.symbol, amount).catch(() => {}); // refund
    throw err;
  }

  const tx = await Transaction.create({
    userId,
    type: 'sell',
    currency: coin.symbol,
    amount,
    usdValue,
    status: 'completed',
    metadata: { coinId, coinName: coin.name, priceAtSale: coin.price },
  });

  return {
    transaction: tx,
    coin: coin.name,
    symbol: coin.symbol,
    cryptoAmount: amount,
    usdReceived: usdValue,
    priceAtSale: coin.price,
  };
}

async function getPortfolio(userId) {
  const wallets = await Wallet.getAll(userId);
  const prices = await cryptoService.getPrices();

  const holdings = wallets
    .filter((w) => parseFloat(w.balance) > 0)
    .map((w) => {
      const priceData = prices.find((p) => p.symbol === w.currency);
      const balance = parseFloat(w.balance);
      const currentPrice = priceData ? priceData.price : (w.currency === 'USD' ? 1 : 0);
      const value = balance * currentPrice;

      return {
        currency: w.currency,
        balance,
        currentPrice,
        value,
        change24h: priceData ? priceData.change24h : 0,
        name: priceData ? priceData.name : w.currency,
      };
    });

  const totalValue = holdings.reduce((sum, h) => sum + h.value, 0);

  return { holdings, totalValue };
}

module.exports = { buyCrypto, sellCrypto, getPortfolio };
