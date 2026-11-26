import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import pg from 'pg';

const { Pool } = pg;

const app = express();
const port = Number(process.env.PORT) || 4000;

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});

app.use(cors());
app.use(express.json());

const formatAccount = (row) => ({
  id: row.id,
  name: row.name,
  balance: Number(row.balance),
  created_at: row.created_at,
});

const formatTransaction = (row) => ({
  id: row.id,
  type: row.type,
  amount: Number(row.amount),
  bank_account_id: row.bank_account_id,
  bank_name: row.bank_name || null,
  category: row.category || '',
  note: row.note || '',
  created_at: row.created_at,
});

async function fetchBootstrap(client) {
  const [accountsRes, txRes] = await Promise.all([
    client.query('SELECT id, name, balance, created_at FROM bank_accounts ORDER BY id ASC'),
    client.query(
      `SELECT t.id, t.type, t.amount, t.bank_account_id, b.name AS bank_name, t.category, t.note, t.created_at
       FROM transactions t
       LEFT JOIN bank_accounts b ON b.id = t.bank_account_id
       ORDER BY t.created_at DESC, t.id DESC
       LIMIT 100`
    ),
  ]);

  const accounts = accountsRes.rows.map(formatAccount);
  const transactions = txRes.rows.map(formatTransaction);

  const totalBalance = accounts.reduce((sum, acc) => sum + acc.balance, 0);
  const totalIncome = transactions
    .filter((t) => t.type === 'income')
    .reduce((sum, t) => sum + t.amount, 0);
  const totalExpense = transactions
    .filter((t) => t.type === 'expense')
    .reduce((sum, t) => sum + t.amount, 0);

  return {
    accounts,
    transactions,
    summary: {
      totalBalance,
      totalIncome,
      totalExpense,
    },
  };
}

app.get('/api/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.get('/api/bootstrap', async (_req, res) => {
  try {
    const data = await fetchBootstrap(pool);
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/accounts', async (_req, res) => {
  try {
    const { rows } = await pool.query(
      'SELECT id, name, balance, created_at FROM bank_accounts ORDER BY id ASC'
    );
    res.json(rows.map(formatAccount));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/accounts', async (req, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const balance = Number(req.body?.balance ?? 0);

  if (!name) {
    return res.status(400).json({ error: 'Account name is required' });
  }
  if (!Number.isFinite(balance) || balance < 0) {
    return res.status(400).json({ error: 'Initial balance must be 0 or greater' });
  }

  try {
    const { rows } = await pool.query(
      'INSERT INTO bank_accounts (name, balance) VALUES ($1, $2) RETURNING id, name, balance, created_at',
      [name, balance]
    );
    res.status(201).json(formatAccount(rows[0]));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/accounts/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Invalid account id' });
  }

  try {
    const { rowCount } = await pool.query('DELETE FROM bank_accounts WHERE id = $1', [id]);
    if (rowCount === 0) {
      return res.status(404).json({ error: 'Account not found' });
    }
    res.json({ deleted: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/transactions', async (_req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT t.id, t.type, t.amount, t.bank_account_id, b.name AS bank_name, t.category, t.note, t.created_at
       FROM transactions t
       LEFT JOIN bank_accounts b ON b.id = t.bank_account_id
       ORDER BY t.created_at DESC, t.id DESC
       LIMIT 100`
    );
    res.json(rows.map(formatTransaction));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/reports/expenses', async (req, res) => {
  const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
  const from = typeof req.query.from === 'string' ? req.query.from.trim() : '';
  const to = typeof req.query.to === 'string' ? req.query.to.trim() : '';

  const dateRe = /^\d{4}-\d{2}-\d{2}$/;
  if (from && !dateRe.test(from)) {
    return res.status(400).json({ error: 'Invalid from date (use YYYY-MM-DD)' });
  }
  if (to && !dateRe.test(to)) {
    return res.status(400).json({ error: 'Invalid to date (use YYYY-MM-DD)' });
  }

  const conditions = ["t.type = 'expense'"];
  const params = [];

  if (category && category !== 'All') {
    params.push(category);
    conditions.push(`t.category = $${params.length}`);
  }
  if (from) {
    params.push(from);
    conditions.push(`t.created_at >= $${params.length}::date`);
  }
  if (to) {
    params.push(to);
    conditions.push(`t.created_at < ($${params.length}::date + INTERVAL '1 day')`);
  }

  try {
    const { rows } = await pool.query(
      `SELECT t.id, t.type, t.amount, t.bank_account_id, b.name AS bank_name, t.category, t.note, t.created_at
       FROM transactions t
       LEFT JOIN bank_accounts b ON b.id = t.bank_account_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY t.created_at DESC, t.id DESC`,
      params
    );

    const items = rows.map(formatTransaction);
    const total = items.reduce((sum, item) => sum + item.amount, 0);

    const catMap = new Map();
    for (const item of items) {
      const key = item.category || 'Other';
      const entry = catMap.get(key) || { category: key, total: 0, count: 0 };
      entry.total += item.amount;
      entry.count += 1;
      catMap.set(key, entry);
    }

    const byCategory = Array.from(catMap.values()).sort((a, b) => b.total - a.total);

    res.json({
      total,
      count: items.length,
      byCategory,
      items,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/transactions', async (req, res) => {
  const type = req.body?.type;
  const amount = Number(req.body?.amount);
  const bankAccountId =
    req.body?.bank_account_id !== undefined && req.body?.bank_account_id !== null && req.body?.bank_account_id !== ''
      ? Number(req.body.bank_account_id)
      : null;
  const rawCategory = typeof req.body?.category === 'string' ? req.body.category.trim() : '';
  const category = type === 'expense' ? rawCategory || 'Other' : rawCategory;
  const note = typeof req.body?.note === 'string' ? req.body.note.trim() : '';

  if (type !== 'income' && type !== 'expense') {
    return res.status(400).json({ error: 'Type must be income or expense' });
  }
  if (!Number.isFinite(amount) || amount <= 0) {
    return res.status(400).json({ error: 'Amount must be greater than 0' });
  }
  if (type === 'expense' && (!Number.isInteger(bankAccountId) || bankAccountId <= 0)) {
    return res.status(400).json({ error: 'Select a bank account for this expense' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    let updatedAccount = null;
    if (bankAccountId !== null) {
      if (!Number.isInteger(bankAccountId) || bankAccountId <= 0) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Invalid bank account' });
      }

      const accRes = await client.query(
        'SELECT id, name, balance FROM bank_accounts WHERE id = $1 FOR UPDATE',
        [bankAccountId]
      );
      if (accRes.rowCount === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Bank account not found' });
      }

      const delta = type === 'expense' ? -amount : amount;
      const updRes = await client.query(
        'UPDATE bank_accounts SET balance = balance + $1 WHERE id = $2 RETURNING id, name, balance, created_at',
        [delta, bankAccountId]
      );
      updatedAccount = formatAccount(updRes.rows[0]);
    }

    const txRes = await client.query(
      `INSERT INTO transactions (type, amount, bank_account_id, category, note)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, type, amount, bank_account_id, category, note, created_at`,
      [type, amount, bankAccountId, category, note]
    );

    await client.query('COMMIT');

    const tx = formatTransaction({
      ...txRes.rows[0],
      bank_name: updatedAccount ? updatedAccount.name : null,
    });

    res.status(201).json({ transaction: tx, account: updatedAccount });
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: err.message });
  } finally {
    client.release();
  }
});

app.delete('/api/transactions/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Invalid transaction id' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const txRes = await client.query(
      'SELECT id, type, amount, bank_account_id FROM transactions WHERE id = $1 FOR UPDATE',
      [id]
    );
    if (txRes.rowCount === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Transaction not found' });
    }

    const tx = txRes.rows[0];
    if (tx.bank_account_id) {
      const reverseDelta = tx.type === 'expense' ? Number(tx.amount) : -Number(tx.amount);
      await client.query(
        'UPDATE bank_accounts SET balance = balance + $1 WHERE id = $2',
        [reverseDelta, tx.bank_account_id]
      );
    }

    await client.query('DELETE FROM transactions WHERE id = $1', [id]);
    await client.query('COMMIT');
    res.json({ deleted: true });
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: err.message });
  } finally {
    client.release();
  }
});

app.listen(port, '0.0.0.0', () => {
  console.log(`Money API running on http://localhost:${port}`);
});

