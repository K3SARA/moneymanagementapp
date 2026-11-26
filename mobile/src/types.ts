export const EXPENSE_CATEGORIES = [
  'Food',
  'Transport',
  'Bills',
  'Shopping',
  'Health',
  'Other',
] as const;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export interface BankAccount {
  id: number;
  name: string;
  balance: number;
  created_at: string;
}

export interface Transaction {
  id: number;
  type: 'income' | 'expense';
  amount: number;
  bank_account_id: number | null;
  bank_name: string | null;
  category: string;
  note: string;
  created_at: string;
}

export interface Summary {
  totalBalance: number;
  totalIncome: number;
  totalExpense: number;
}

export interface BootstrapData {
  accounts: BankAccount[];
  transactions: Transaction[];
  summary: Summary;
}

export interface ExpenseReportCategory {
  category: string;
  total: number;
  count: number;
}

export interface ExpenseReport {
  total: number;
  count: number;
  byCategory: ExpenseReportCategory[];
  items: Transaction[];
}
