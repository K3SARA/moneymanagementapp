import type { BankAccount, BootstrapData, ExpenseReport, Transaction } from './types';

const DEFAULT_RAILWAY_URL = 'https://moneymanagementapp-production-a7b9b1cd.up.railway.app';

function resolveApiUrl(): string {
  const envUrl = process.env.EXPO_PUBLIC_API_URL;
  if (envUrl) return envUrl.replace(/\/$/, '');

  return DEFAULT_RAILWAY_URL;
}

export const API_URL = resolveApiUrl();

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(options?.headers || {}),
    },
    ...options,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Request failed');
  }
  return data as T;
}

export const api = {
  getBootstrap: () => request<BootstrapData>('/api/bootstrap'),

  addAccount: (name: string, balance: number) =>
    request<BankAccount>('/api/accounts', {
      method: 'POST',
      body: JSON.stringify({ name, balance }),
    }),

  deleteAccount: (id: number) =>
    request<{ deleted: boolean }>(`/api/accounts/${id}`, {
      method: 'DELETE',
    }),

  addTransaction: (payload: {
    type: 'income' | 'expense';
    amount: number;
    bank_account_id: number | null;
    category?: string;
    note: string;
  }) =>
    request<{ transaction: Transaction; account: BankAccount | null }>('/api/transactions', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getExpenseReport: (params: { category?: string; from?: string; to?: string }) => {
    const query = new URLSearchParams();
    if (params.category && params.category !== 'All') query.set('category', params.category);
    if (params.from) query.set('from', params.from);
    if (params.to) query.set('to', params.to);
    const qs = query.toString();
    return request<ExpenseReport>(`/api/reports/expenses${qs ? `?${qs}` : ''}`);
  },

  deleteTransaction: (id: number) =>
    request<{ deleted: boolean }>(`/api/transactions/${id}`, {
      method: 'DELETE',
    }),
};

