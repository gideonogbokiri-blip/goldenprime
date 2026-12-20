const supabase = require('../config/supabase');
const { roundBalance } = require('../utils/amount');

const MAX_ATTEMPTS = 6;

class Wallet {
  static async getOrCreate(userId, currency) {
    const { data: existing } = await supabase
      .from('wallets')
      .select('*')
      .eq('user_id', userId)
      .eq('currency', currency)
      .single();

    if (existing) return existing;

    const { data, error } = await supabase
      .from('wallets')
      .insert({ user_id: userId, currency })
      .select()
      .single();

    if (error) throw error;
    return data;
  }

  static async getAll(userId) {
    const { data, error } = await supabase
      .from('wallets')
      .select('*')
      .eq('user_id', userId)
      .order('currency');

    if (error) throw error;
    return data || [];
  }

  static async getBalance(userId, currency) {
    const { data } = await supabase
      .from('wallets')
      .select('balance')
      .eq('user_id', userId)
      .eq('currency', currency)
      .single();

    return data ? parseFloat(data.balance) || 0 : 0;
  }

  // Adds `amount` to the balance. Uses compare-and-set (update only if the
  // balance is still what we read) with retries, so two concurrent credits
  // can never overwrite each other and lose money.
  static async updateBalance(userId, currency, amount) {
    const delta = Number(amount);
    if (!Number.isFinite(delta) || delta === 0) {
      throw Object.assign(new Error('Invalid amount'), { status: 400 });
    }

    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const { data: existing } = await supabase
        .from('wallets')
        .select('id, balance')
        .eq('user_id', userId)
        .eq('currency', currency)
        .single();

      if (!existing) {
        const { error } = await supabase
          .from('wallets')
          .insert({ user_id: userId, currency, balance: roundBalance(delta) });
        if (!error) return;
        if (error.code !== '23505') throw error; // unique violation: someone created it, retry
        continue;
      }

      const current = parseFloat(existing.balance) || 0;
      const newBalance = roundBalance(current + delta);
      const { data: updated, error } = await supabase
        .from('wallets')
        .update({ balance: newBalance, updated_at: new Date().toISOString() })
        .eq('id', existing.id)
        .eq('balance', existing.balance)
        .select('id');

      if (error) throw error;
      if (updated && updated.length > 0) return;
      // Balance changed under us: retry with the fresh value.
    }

    throw Object.assign(new Error('Wallet is busy, please try again'), { status: 409 });
  }

  // Atomically deducts `amount` only if the balance covers it.
  // Returns false (nothing changed) when funds are insufficient.
  static async tryDebit(userId, currency, amount) {
    const debit = Number(amount);
    if (!Number.isFinite(debit) || debit <= 0) {
      throw Object.assign(new Error('Invalid amount'), { status: 400 });
    }

    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const { data: existing } = await supabase
        .from('wallets')
        .select('id, balance')
        .eq('user_id', userId)
        .eq('currency', currency)
        .single();

      if (!existing) return false;
      const current = parseFloat(existing.balance) || 0;
      if (current < debit) return false;

      const { data: updated, error } = await supabase
        .from('wallets')
        .update({ balance: roundBalance(current - debit), updated_at: new Date().toISOString() })
        .eq('id', existing.id)
        .eq('balance', existing.balance)
        .select('id');

      if (error) throw error;
      if (updated && updated.length > 0) return true;
    }

    throw Object.assign(new Error('Wallet is busy, please try again'), { status: 409 });
  }

  static async setBalance(userId, currency, balance) {
    const { data: existing } = await supabase
      .from('wallets')
      .select('id')
      .eq('user_id', userId)
      .eq('currency', currency)
      .single();

    if (existing) {
      const { error } = await supabase
        .from('wallets')
        .update({ balance, updated_at: new Date().toISOString() })
        .eq('id', existing.id);
      if (error) throw error;
    } else {
      const { error } = await supabase
        .from('wallets')
        .insert({ user_id: userId, currency, balance });
      if (error) throw error;
    }
  }
}

module.exports = Wallet;
