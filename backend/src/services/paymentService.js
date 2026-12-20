const Stripe = require('stripe');
const Transaction = require('../models/Transaction');
const Wallet = require('../models/Wallet');
const supabase = require('../config/supabase');
const { parseAmount } = require('../utils/amount');

// Create the Stripe client lazily: if the key is missing the API must still
// boot (and say card payments are unavailable) instead of crashing.
let stripeClient = null;
function getStripe() {
  if (!process.env.STRIPE_SECRET_KEY) {
    throw Object.assign(new Error('Card payments are not configured'), { status: 503 });
  }
  if (!stripeClient) stripeClient = new Stripe(process.env.STRIPE_SECRET_KEY);
  return stripeClient;
}

async function createDepositIntent(userId, amountUsd, currency = 'usd') {
  const amount = parseAmount(amountUsd, { field: 'amount' });
  const stripe = getStripe();

  const paymentIntent = await stripe.paymentIntents.create({
    amount: Math.round(amount * 100),
    currency,
    metadata: { userId, type: 'deposit' },
  });

  await Transaction.create({
    userId,
    type: 'deposit',
    currency: 'USD',
    amount,
    usdValue: amount,
    stripePaymentId: paymentIntent.id,
    metadata: { clientSecret: paymentIntent.client_secret },
  });

  return {
    clientSecret: paymentIntent.client_secret,
    paymentIntentId: paymentIntent.id,
  };
}

async function confirmDeposit(paymentIntentId) {
  const stripe = getStripe();
  const paymentIntent = await stripe.paymentIntents.retrieve(paymentIntentId);

  if (paymentIntent.status !== 'succeeded') {
    return { success: false, status: paymentIntent.status };
  }

  const found = await Transaction.findByStripePaymentId(paymentIntentId);
  if (!found) return { success: false, error: 'Transaction not found' };
  if (found.status === 'completed') return { success: true, alreadyProcessed: true };

  // Claim atomically before crediting, so two webhook deliveries can't double-credit.
  const tx = await Transaction.claim(found.id, {
    expectedType: 'deposit',
    newStatus: 'completed',
    metadata: { confirmedAt: new Date().toISOString() },
  });

  try {
    await Wallet.updateBalance(tx.user_id, 'USD', parseFloat(tx.amount));
  } catch (err) {
    await Transaction.releaseClaim(tx.id, err.message);
    throw err;
  }

  return { success: true, amount: tx.amount };
}

async function createWithdrawRequest(userId, amountUsd, bankDetails = {}) {
  const amount = parseAmount(amountUsd, { field: 'amount' });

  // Atomically lock the funds. Checking the balance first and deducting after
  // lets two concurrent requests both pass the check and overdraw the account.
  const locked = await Wallet.tryDebit(userId, 'USD', amount);
  if (!locked) {
    throw Object.assign(new Error('Insufficient USD balance'), { status: 400 });
  }

  let tx;
  try {
    tx = await Transaction.create({
      userId,
      type: 'withdrawal',
      currency: 'USD',
      amount,
      usdValue: amount,
      status: 'pending',
      metadata: {
        method: 'bank_transfer',
        bankName: bankDetails.bankName || null,
        accountNumber: bankDetails.accountNumber || null,
        accountName: bankDetails.accountName || null,
        requestedAt: new Date().toISOString(),
      },
    });
  } catch (err) {
    // Never leave the customer's money locked without a withdrawal record.
    await Wallet.updateBalance(userId, 'USD', amount).catch(() => {});
    throw err;
  }

  return tx;
}

async function approveWithdrawal(txId, adminId, notes) {
  // Funds were locked at request time; claiming just prevents double review.
  const tx = await Transaction.claim(txId, {
    expectedType: 'withdrawal',
    newStatus: 'completed',
    metadata: { approvedBy: adminId, approvedAt: new Date().toISOString(), adminNotes: notes || null },
  });

  const { data: user } = await supabase.from('users').select('email').eq('id', tx.user_id).maybeSingle();
  if (user?.email) {
    try {
      const { sendWithdrawalStatusEmail } = require('./emailService');
      await sendWithdrawalStatusEmail(user.email, { amount: parseFloat(tx.amount).toFixed(2), status: 'approved' });
    } catch (err) {
      console.error('Failed to send withdrawal email:', err.message);
    }
  }

  return tx;
}

async function rejectWithdrawal(txId, adminId, reason) {
  // Claim first so a double click can't refund the locked funds twice.
  const tx = await Transaction.claim(txId, {
    expectedType: 'withdrawal',
    newStatus: 'rejected',
    metadata: {
      rejectedBy: adminId,
      rejectedAt: new Date().toISOString(),
      rejectionReason: reason || 'No reason provided',
    },
  });

  try {
    await Wallet.updateBalance(tx.user_id, 'USD', parseFloat(tx.amount));
  } catch (err) {
    await Transaction.releaseClaim(txId, err.message);
    throw err;
  }

  const { data: user } = await supabase.from('users').select('email').eq('id', tx.user_id).maybeSingle();
  if (user?.email) {
    try {
      const { sendWithdrawalStatusEmail } = require('./emailService');
      await sendWithdrawalStatusEmail(user.email, {
        amount: parseFloat(tx.amount).toFixed(2),
        status: 'rejected',
        reason,
      });
    } catch (err) {
      console.error('Failed to send withdrawal email:', err.message);
    }
  }

  return tx;
}

async function handleWebhook(event) {
  if (event.type === 'payment_intent.succeeded') {
    const paymentIntent = event.data.object;
    return await confirmDeposit(paymentIntent.id);
  }
  return { success: true, ignored: true };
}

module.exports = { createDepositIntent, confirmDeposit, createWithdrawRequest, approveWithdrawal, rejectWithdrawal, handleWebhook };