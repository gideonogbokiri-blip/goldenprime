const Wallet = require('../models/Wallet');
const Transaction = require('../models/Transaction');
const paymentService = require('../services/paymentService');
const { parseAmount } = require('../utils/amount');

async function getWallets(req, res, next) {
  try {
    const wallets = await Wallet.getAll(req.user.id);
    res.json({ wallets });
  } catch (err) {
    next(err);
  }
}

async function getTransactions(req, res, next) {
  try {
    const limit = parseInt(req.query.limit) || 50;
    const offset = parseInt(req.query.offset) || 0;
    const transactions = await Transaction.findByUser(req.user.id, { limit, offset });
    res.json({ transactions });
  } catch (err) {
    next(err);
  }
}

async function createDeposit(req, res, next) {
  try {
    const { amount } = req.body;
    const amt = parseAmount(amount, { field: 'amount', max: 10000 });
    if (amt < 10) {
      return res.status(400).json({ error: 'Minimum deposit is $10' });
    }

    const result = await paymentService.createDepositIntent(req.user.id, amt);
    res.json(result);
  } catch (err) {
    next(err);
  }
}

async function createWithdraw(req, res, next) {
  try {
    const { amount, bankName, accountNumber, accountName } = req.body;
    const amt = parseAmount(amount, { field: 'amount' });
    if (!bankName || !accountNumber || !accountName) {
      return res.status(400).json({ error: 'Bank name, account number, and account name are required' });
    }

    const tx = await paymentService.createWithdrawRequest(req.user.id, amt, { bankName, accountNumber, accountName });
    res.json({ message: 'Withdrawal requested. Funds are locked until admin approval.', transaction: tx });
  } catch (err) {
    next(err);
  }
}

async function webhook(req, res, next) {
  try {
    const event = req.body;
    const result = await paymentService.handleWebhook(event);
    res.json(result);
  } catch (err) {
    next(err);
  }
}

async function devDeposit(req, res, next) {
  try {
    if (process.env.NODE_ENV !== 'development') {
      return res.status(403).json({ error: 'Only available in development' });
    }
    const { amount } = req.body;
    const amt = parseAmount(amount, { field: 'amount' });
    await Wallet.updateBalance(req.user.id, 'USD', amt);
    const tx = await Transaction.create({
      userId: req.user.id,
      type: 'deposit',
      currency: 'USD',
      amount: amt,
      usdValue: amt,
      status: 'completed',
      metadata: { method: 'dev_deposit' },
    });
    res.json({ message: `Deposited $${amt}`, transaction: tx });
  } catch (err) {
    next(err);
  }
}

module.exports = { getWallets, getTransactions, createDeposit, createWithdraw, webhook, devDeposit };
