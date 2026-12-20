const Wallet = require('../models/Wallet');
const Transaction = require('../models/Transaction');
const supabase = require('../config/supabase');
const { parseAmount } = require('../utils/amount');

const GPG_PRICE = 50;
const GPG_SYMBOL = 'GPG';
const GPG_NAME = 'GoldenPrime Gold Coin';
const LAUNCH_DATE = '2026-10-01T00:00:00Z';
const TOTAL_SUPPLY = 1000000;

async function getCoinInfo() {
  const { count: totalPreordered } = await supabase
    .from('wallets')
    .select('id', { count: 'exact', head: true })
    .eq('currency', 'GPG')
    .gt('balance', 0);

  const totalSold = await supabase
    .from('wallets')
    .select('balance')
    .eq('currency', 'GPG');

  let totalAmount = 0;
  if (totalSold.data) {
    totalAmount = totalSold.data.reduce((sum, w) => sum + parseFloat(w.balance), 0);
  }

  return {
    name: GPG_NAME,
    symbol: GPG_SYMBOL,
    price: GPG_PRICE,
    launchDate: LAUNCH_DATE,
    totalSupply: TOTAL_SUPPLY,
    totalSold: totalAmount,
    remaining: TOTAL_SUPPLY - totalAmount,
    percentSold: ((totalAmount / TOTAL_SUPPLY) * 100).toFixed(2),
  };
}

async function preorder(userId, usdAmount, paymentMethod, paymentDetails = {}) {
  const amt = parseAmount(usdAmount, { field: 'amount', max: 100000 });
  if (amt < 50) throw Object.assign(new Error('Minimum preorder is $50 (1 GPG coin)'), { status: 400 });

  const coinInfo = await getCoinInfo();
  if (coinInfo.remaining <= 0) {
    throw Object.assign(new Error('All GPG coins have been sold'), { status: 400 });
  }

  const gpgAmount = amt / GPG_PRICE;

  const user = await supabase.from('users').select('email, first_name, last_name').eq('id', userId).single();
  const userName = `${user.data.first_name || ''} ${user.data.last_name || ''}`.trim() || user.data.email;

  const tx = await Transaction.create({
    userId,
    type: 'preorder',
    currency: 'GPG',
    amount: gpgAmount,
    usdValue: amt,
    status: 'pending',
    metadata: {
      coinName: GPG_NAME,
      coinSymbol: GPG_SYMBOL,
      pricePerCoin: GPG_PRICE,
      gpgAmount,
      paymentMethod,
      userName,
      userEmail: user.data.email,
      ...paymentDetails,
      requestedAt: new Date().toISOString(),
    },
  });

  return {
    transaction: tx,
    gpgAmount,
    usdAmount: amt,
    pricePerCoin: GPG_PRICE,
    paymentMethod,
  };
}

async function approvePreorder(txId, adminId, notes) {
  // Claim first so two approvals can't credit the same preorder twice.
  const tx = await Transaction.claim(txId, {
    expectedType: 'preorder',
    newStatus: 'completed',
    metadata: { approvedBy: adminId, approvedAt: new Date().toISOString(), adminNotes: notes || null },
  });

  const gpgAmount = parseFloat(tx.amount);
  if (!Number.isFinite(gpgAmount) || gpgAmount <= 0) {
    await Transaction.releaseClaim(txId, 'Stored amount is invalid');
    throw Object.assign(new Error('Stored amount is invalid'), { status: 400 });
  }

  try {
    await Wallet.updateBalance(tx.user_id, 'GPG', gpgAmount);
  } catch (err) {
    await Transaction.releaseClaim(txId, err.message);
    throw err;
  }

  return tx;
}

async function rejectPreorder(txId, adminId, reason) {
  return Transaction.claim(txId, {
    expectedType: 'preorder',
    newStatus: 'rejected',
    metadata: {
      rejectedBy: adminId,
      rejectedAt: new Date().toISOString(),
      rejectionReason: reason || 'No reason provided',
    },
  });
}

async function getMyPreorders(userId, { limit = 20, offset = 0 } = {}) {
  const { data, error } = await supabase
    .from('transactions')
    .select('*')
    .eq('user_id', userId)
    .eq('type', 'preorder')
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1);
  if (error) throw error;
  return data || [];
}

async function getAllPreorders({ limit = 50, offset = 0, status = null } = {}) {
  let query = supabase
    .from('transactions')
    .select('*, users:user_id(email, first_name, last_name)')
    .eq('type', 'preorder');
  if (status) query = query.eq('status', status);
  query = query.order('created_at', { ascending: false }).range(offset, offset + limit - 1);
  const { data, error } = await query;
  if (error) throw error;
  return data || [];
}

async function getPortfolio(userId) {
  const { data: wallets } = await supabase
    .from('wallets')
    .select('*')
    .eq('user_id', userId);

  const coinInfo = await getCoinInfo();
  const holdings = (wallets || [])
    .filter(w => parseFloat(w.balance) > 0)
    .map(w => {
      if (w.currency === 'GPG') {
        return {
          currency: 'GPG',
          name: GPG_NAME,
          balance: parseFloat(w.balance),
          currentPrice: GPG_PRICE,
          value: parseFloat(w.balance) * GPG_PRICE,
          type: 'gold_coin',
        };
      }
      if (w.currency === 'USD') {
        return {
          currency: 'USD',
          name: 'US Dollar',
          balance: parseFloat(w.balance),
          currentPrice: 1,
          value: parseFloat(w.balance),
          type: 'fiat',
        };
      }
      return {
        currency: w.currency,
        name: w.currency,
        balance: parseFloat(w.balance),
        currentPrice: 0,
        value: 0,
        type: 'other',
      };
    });

  const totalValue = holdings.reduce((sum, h) => sum + h.value, 0);
  return { holdings, totalValue, coinInfo };
}

module.exports = {
  getCoinInfo,
  preorder,
  approvePreorder,
  rejectPreorder,
  getMyPreorders,
  getAllPreorders,
  getPortfolio,
  GPG_PRICE,
  GPG_SYMBOL,
};
