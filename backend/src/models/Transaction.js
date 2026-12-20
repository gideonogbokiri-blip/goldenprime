const supabase = require('../config/supabase');

class Transaction {
  static async create({ userId, type, currency, amount, usdValue, status, stripePaymentId, txHash, metadata }) {
    const { data, error } = await supabase
      .from('transactions')
      .insert({
        user_id: userId,
        type,
        currency,
        amount,
        usd_value: usdValue || null,
        status: status || 'pending',
        stripe_payment_id: stripePaymentId || null,
        tx_hash: txHash || null,
        metadata: metadata || null,
      })
      .select()
      .single();

    if (error) throw error;
    return data;
  }

  static async updateStatus(id, status) {
    const { data, error } = await supabase
      .from('transactions')
      .update({ status })
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;
    return data;
  }

  // Atomically moves a transaction out of 'pending' exactly once.
  // Two concurrent approvals (double click, two admins) would otherwise both
  // pass a read-then-check and credit the wallet twice.
  static async claim(id, { expectedType, newStatus, metadata = {} } = {}) {
    const { data: tx, error: fetchErr } = await supabase
      .from('transactions')
      .select('*')
      .eq('id', id)
      .single();

    if (fetchErr || !tx) throw Object.assign(new Error('Transaction not found'), { status: 404 });
    if (expectedType && tx.type !== expectedType) {
      throw Object.assign(new Error(`Not a ${expectedType} transaction`), { status: 400 });
    }
    if (tx.status !== 'pending') {
      throw Object.assign(new Error('Transaction already processed'), { status: 400 });
    }

    const { data: claimed, error } = await supabase
      .from('transactions')
      .update({ status: newStatus, metadata: { ...tx.metadata, ...metadata } })
      .eq('id', id)
      .eq('status', 'pending') // only one request can win this
      .select()
      .single();

    if (error || !claimed) {
      throw Object.assign(new Error('Transaction already processed'), { status: 400 });
    }
    return claimed;
  }

  // Puts a claimed transaction back to pending when the follow-up step
  // (wallet credit/refund) failed, so the admin can retry.
  static async releaseClaim(id, reason) {
    const { data: tx } = await supabase
      .from('transactions')
      .select('metadata')
      .eq('id', id)
      .single();

    await supabase
      .from('transactions')
      .update({
        status: 'pending',
        metadata: { ...(tx?.metadata || {}), lastFailure: reason || 'Unknown error', failedAt: new Date().toISOString() },
      })
      .eq('id', id);
  }


  static async findByUser(userId, { limit = 50, offset = 0 } = {}) {
    const { data, error } = await supabase
      .from('transactions')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (error) throw error;
    return data || [];
  }

  static async findById(id) {
    const { data, error } = await supabase
      .from('transactions')
      .select('*')
      .eq('id', id)
      .single();

    if (error && error.code !== 'PGRST116') throw error;
    return data;
  }

  static async findByTrade(userId, type, tradeId) {
    const { data, error } = await supabase
      .from('transactions')
      .select('id')
      .eq('user_id', userId)
      .eq('type', type)
      .contains('metadata', { tradeId })
      .maybeSingle();

    if (error) throw error;
    return data;
  }

  static async findByStripePaymentId(paymentId) {
    const { data, error } = await supabase
      .from('transactions')
      .select('*')
      .eq('stripe_payment_id', paymentId)
      .single();

    if (error && error.code !== 'PGRST116') throw error;
    return data;
  }
}

module.exports = Transaction;
