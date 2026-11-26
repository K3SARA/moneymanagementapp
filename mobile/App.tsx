import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { api } from './src/api';
import {
  EXPENSE_CATEGORIES,
  type BankAccount,
  type ExpenseReport,
  type Summary,
  type Transaction,
} from './src/types';

type DatePreset = 'all' | 'today' | '7d' | '30d' | 'custom';

const formatMoney = (value: number) => {
  const abs = Math.abs(value);
  const formatted = abs.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return value < 0 ? `-LKR ${formatted}` : `LKR ${formatted}`;
};

const toIsoDate = (date: Date) => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const formatShortDate = (iso: string) => {
  const d = new Date(iso);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};

export default function App() {
  const [tab, setTab] = useState<'home' | 'report'>('home');

  const [accounts, setAccounts] = useState<BankAccount[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [summary, setSummary] = useState<Summary>({
    totalBalance: 0,
    totalIncome: 0,
    totalExpense: 0,
  });

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [online, setOnline] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Transaction modal state
  const [txModalType, setTxModalType] = useState<'income' | 'expense' | null>(null);
  const [amountInput, setAmountInput] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [selectedBankId, setSelectedBankId] = useState<number | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<string>('Food');
  const [submitting, setSubmitting] = useState(false);

  // Bank account modal state
  const [bankModalOpen, setBankModalOpen] = useState(false);
  const [bankNameInput, setBankNameInput] = useState('');
  const [bankBalanceInput, setBankBalanceInput] = useState('');

  // Report state
  const [reportCategory, setReportCategory] = useState<string>('All');
  const [datePreset, setDatePreset] = useState<DatePreset>('all');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [report, setReport] = useState<ExpenseReport>({
    total: 0,
    count: 0,
    byCategory: [],
    items: [],
  });
  const [reportLoading, setReportLoading] = useState(false);

  const loadData = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    try {
      const data = await api.getBootstrap();
      setAccounts(data.accounts);
      setTransactions(data.transactions);
      setSummary(data.summary);
      setOnline(true);
      setErrorMsg(null);
    } catch (err: any) {
      setOnline(false);
      setErrorMsg(err?.message || 'Offline');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  const getDateRange = useCallback((): { from?: string; to?: string } => {
    const today = new Date();
    if (datePreset === 'today') {
      const d = toIsoDate(today);
      return { from: d, to: d };
    }
    if (datePreset === '7d') {
      const start = new Date(today);
      start.setDate(today.getDate() - 6);
      return { from: toIsoDate(start), to: toIsoDate(today) };
    }
    if (datePreset === '30d') {
      const start = new Date(today);
      start.setDate(today.getDate() - 29);
      return { from: toIsoDate(start), to: toIsoDate(today) };
    }
    if (datePreset === 'custom') {
      const dateRe = /^\d{4}-\d{2}-\d{2}$/;
      return {
        from: dateRe.test(customFrom.trim()) ? customFrom.trim() : undefined,
        to: dateRe.test(customTo.trim()) ? customTo.trim() : undefined,
      };
    }
    return {};
  }, [datePreset, customFrom, customTo]);

  const loadReport = useCallback(async () => {
    setReportLoading(true);
    try {
      const range = getDateRange();
      const data = await api.getExpenseReport({
        category: reportCategory,
        from: range.from,
        to: range.to,
      });
      setReport(data);
    } catch {
      // Keep existing report state if filter input is incomplete
    } finally {
      setReportLoading(false);
    }
  }, [reportCategory, getDateRange]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (tab === 'report') {
      loadReport();
    }
  }, [tab, loadReport]);

  const openTxModal = (type: 'income' | 'expense') => {
    setTxModalType(type);
    setAmountInput('');
    setNoteInput('');
    setSelectedCategory('Food');
    setSelectedBankId(accounts.length > 0 ? accounts[0].id : null);
  };

  const handleSaveTransaction = async () => {
    if (!txModalType) return;
    const amount = Number(amountInput);
    if (!Number.isFinite(amount) || amount <= 0) {
      Alert.alert('Invalid amount', 'Enter an amount greater than 0.');
      return;
    }

    if (txModalType === 'expense' && !selectedBankId) {
      Alert.alert('Select bank', 'Choose which bank account to pay from.');
      return;
    }

    setSubmitting(true);
    try {
      await api.addTransaction({
        type: txModalType,
        amount,
        bank_account_id: selectedBankId,
        category: txModalType === 'expense' ? selectedCategory : '',
        note: noteInput.trim(),
      });
      setTxModalType(null);
      await loadData();
      if (tab === 'report') await loadReport();
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not save');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddBank = async () => {
    const name = bankNameInput.trim();
    const balance = bankBalanceInput.trim() === '' ? 0 : Number(bankBalanceInput);

    if (!name) {
      Alert.alert('Name required', 'Enter a bank name.');
      return;
    }
    if (!Number.isFinite(balance) || balance < 0) {
      Alert.alert('Invalid balance', 'Enter 0 or a positive balance.');
      return;
    }

    setSubmitting(true);
    try {
      const created = await api.addAccount(name, balance);
      setBankModalOpen(false);
      setBankNameInput('');
      setBankBalanceInput('');
      if (txModalType) {
        setSelectedBankId(created.id);
      }
      await loadData();
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not add bank');
    } finally {
      setSubmitting(false);
    }
  };

  const confirmDeleteBank = (acc: BankAccount) => {
    if (Platform.OS === 'web') {
      if (window.confirm(`Remove ${acc.name}?`)) {
        api.deleteAccount(acc.id).then(() => loadData());
      }
      return;
    }
    Alert.alert(acc.name, 'Remove this bank account?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          await api.deleteAccount(acc.id);
          await loadData();
        },
      },
    ]);
  };

  const confirmDeleteTx = (tx: Transaction) => {
    if (Platform.OS === 'web') {
      if (window.confirm('Delete this entry?')) {
        api.deleteTransaction(tx.id).then(() => {
          loadData();
          if (tab === 'report') loadReport();
        });
      }
      return;
    }
    Alert.alert('Delete entry?', 'Bank balance will be updated.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await api.deleteTransaction(tx.id);
          await loadData();
          if (tab === 'report') await loadReport();
        },
      },
    ]);
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.center}>
        <ActivityIndicator size="small" color="#111827" />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar style="dark" />
      <View style={styles.shell}>
        {/* Top Minimal Nav */}
        <View style={styles.topBar}>
          <View style={styles.tabSwitch}>
            <TouchableOpacity
              style={[styles.tabBtn, tab === 'home' && styles.tabBtnActive]}
              onPress={() => setTab('home')}
              activeOpacity={0.8}
            >
              <Text style={[styles.tabText, tab === 'home' && styles.tabTextActive]}>
                Home
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.tabBtn, tab === 'report' && styles.tabBtnActive]}
              onPress={() => setTab('report')}
              activeOpacity={0.8}
            >
              <Text style={[styles.tabText, tab === 'report' && styles.tabTextActive]}>
                Report
              </Text>
            </TouchableOpacity>
          </View>
          <View style={[styles.dot, { backgroundColor: online ? '#10B981' : '#EF4444' }]} />
        </View>

        {tab === 'home' ? (
          <>
            {/* Header / Total Balance */}
            <View style={styles.header}>
              <Text style={styles.label}>Balance</Text>
              <Text style={styles.totalAmount}>{formatMoney(summary.totalBalance)}</Text>

              <View style={styles.pillsRow}>
                <View style={[styles.pill, styles.pillIncome]}>
                  <Text style={styles.pillIncomeText}>+{formatMoney(summary.totalIncome)}</Text>
                </View>
                <View style={[styles.pill, styles.pillExpense]}>
                  <Text style={styles.pillExpenseText}>-{formatMoney(summary.totalExpense)}</Text>
                </View>
              </View>

              {errorMsg ? <Text style={styles.errorBanner}>{errorMsg}</Text> : null}
            </View>

            {/* Action Buttons */}
            <View style={styles.actionsRow}>
              <TouchableOpacity
                style={[styles.actionBtn, styles.incomeBtn]}
                onPress={() => openTxModal('income')}
                activeOpacity={0.75}
              >
                <Text style={styles.incomeBtnText}>+ Income</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.actionBtn, styles.expenseBtn]}
                onPress={() => openTxModal('expense')}
                activeOpacity={0.75}
              >
                <Text style={styles.expenseBtnText}>− Expense</Text>
              </TouchableOpacity>
            </View>

            {/* Bank Accounts */}
            <View style={styles.section}>
              <View style={styles.sectionHead}>
                <Text style={styles.sectionTitle}>Banks</Text>
                <TouchableOpacity
                  style={styles.addChip}
                  onPress={() => setBankModalOpen(true)}
                  activeOpacity={0.7}
                >
                  <Text style={styles.addChipText}>+ Add</Text>
                </TouchableOpacity>
              </View>

              {accounts.length === 0 ? (
                <TouchableOpacity
                  style={styles.emptyCard}
                  onPress={() => setBankModalOpen(true)}
                  activeOpacity={0.7}
                >
                  <Text style={styles.emptyText}>+ Add bank account</Text>
                </TouchableOpacity>
              ) : (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.bankScroll}
                >
                  {accounts.map((acc) => (
                    <TouchableOpacity
                      key={acc.id}
                      style={styles.bankCard}
                      onLongPress={() => confirmDeleteBank(acc)}
                      activeOpacity={0.85}
                    >
                      <Text style={styles.bankName} numberOfLines={1}>
                        {acc.name}
                      </Text>
                      <Text style={styles.bankBalance}>{formatMoney(acc.balance)}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              )}
            </View>

            {/* Activity */}
            <View style={[styles.section, styles.flexSection]}>
              <View style={styles.sectionHead}>
                <Text style={styles.sectionTitle}>Activity</Text>
              </View>

              <FlatList
                data={transactions}
                keyExtractor={(item) => String(item.id)}
                showsVerticalScrollIndicator={false}
                refreshControl={
                  <RefreshControl refreshing={refreshing} onRefresh={() => loadData(true)} />
                }
                contentContainerStyle={
                  transactions.length === 0 ? styles.emptyListContainer : styles.txList
                }
                ListEmptyComponent={<Text style={styles.emptyMuted}>No entries yet</Text>}
                renderItem={({ item }) => {
                  const isIncome = item.type === 'income';
                  const subParts = [item.category, item.bank_name].filter(Boolean);
                  return (
                    <TouchableOpacity
                      style={styles.txRow}
                      onLongPress={() => confirmDeleteTx(item)}
                      activeOpacity={0.75}
                    >
                      <View
                        style={[
                          styles.txDot,
                          { backgroundColor: isIncome ? '#10B981' : '#EF4444' },
                        ]}
                      />
                      <View style={styles.txMeta}>
                        <Text style={styles.txTitle} numberOfLines={1}>
                          {item.note || item.category || (isIncome ? 'Income' : 'Expense')}
                        </Text>
                        {subParts.length > 0 ? (
                          <Text style={styles.txSub} numberOfLines={1}>
                            {subParts.join(' · ')}
                          </Text>
                        ) : null}
                      </View>
                      <Text
                        style={[
                          styles.txAmount,
                          { color: isIncome ? '#059669' : '#111827' },
                        ]}
                      >
                        {isIncome ? '+' : '−'}
                        {formatMoney(item.amount)}
                      </Text>
                    </TouchableOpacity>
                  );
                }}
              />
            </View>
          </>
        ) : (
          /* Minimal Expense Report View */
          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.reportScroll}
          >
            {/* Date Filter Pills */}
            <View style={styles.filterRow}>
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'today', label: 'Today' },
                  { id: '7d', label: '7D' },
                  { id: '30d', label: '30D' },
                  { id: 'custom', label: 'Dates' },
                ] as { id: DatePreset; label: string }[]
              ).map((p) => {
                const active = datePreset === p.id;
                return (
                  <TouchableOpacity
                    key={p.id}
                    style={[styles.filterPill, active && styles.filterPillActive]}
                    onPress={() => setDatePreset(p.id)}
                    activeOpacity={0.75}
                  >
                    <Text style={[styles.filterPillText, active && styles.filterPillTextActive]}>
                      {p.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {datePreset === 'custom' ? (
              <View style={styles.customDateRow}>
                <TextInput
                  style={styles.dateInput}
                  placeholder="From YYYY-MM-DD"
                  placeholderTextColor="#9CA3AF"
                  value={customFrom}
                  onChangeText={setCustomFrom}
                />
                <TextInput
                  style={styles.dateInput}
                  placeholder="To YYYY-MM-DD"
                  placeholderTextColor="#9CA3AF"
                  value={customTo}
                  onChangeText={setCustomTo}
                />
              </View>
            ) : null}

            {/* Category Filter Pills */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.catFilterScroll}
            >
              {['All', ...EXPENSE_CATEGORIES].map((cat) => {
                const active = reportCategory === cat;
                return (
                  <TouchableOpacity
                    key={cat}
                    style={[styles.filterPill, active && styles.filterPillActive]}
                    onPress={() => setReportCategory(cat)}
                    activeOpacity={0.75}
                  >
                    <Text style={[styles.filterPillText, active && styles.filterPillTextActive]}>
                      {cat}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {/* Total Card */}
            <View style={styles.reportTotalCard}>
              <View style={styles.reportTotalHead}>
                <Text style={styles.label}>Spent</Text>
                <Text style={styles.reportCount}>
                  {report.count} {report.count === 1 ? 'entry' : 'entries'}
                </Text>
              </View>
              {reportLoading ? (
                <ActivityIndicator size="small" color="#111827" style={{ marginTop: 10 }} />
              ) : (
                <Text style={styles.reportTotalAmount}>{formatMoney(report.total)}</Text>
              )}
            </View>

            {/* Category Breakdown */}
            {report.byCategory.length > 0 ? (
              <View style={styles.breakdownCard}>
                {report.byCategory.map((row) => {
                  const pct = report.total > 0 ? Math.round((row.total / report.total) * 100) : 0;
                  return (
                    <View key={row.category} style={styles.breakdownRow}>
                      <View style={styles.breakdownHead}>
                        <Text style={styles.breakdownCat}>{row.category}</Text>
                        <Text style={styles.breakdownAmt}>{formatMoney(row.total)}</Text>
                      </View>
                      <View style={styles.barTrack}>
                        <View style={[styles.barFill, { width: `${pct}%` }]} />
                      </View>
                    </View>
                  );
                })}
              </View>
            ) : null}

            {/* Filtered Expenses */}
            <View style={styles.txList}>
              {report.items.length === 0 ? (
                <View style={styles.emptyReportBox}>
                  <Text style={styles.emptyMuted}>No expenses match</Text>
                </View>
              ) : (
                report.items.map((item) => {
                  const subParts = [
                    item.category,
                    item.bank_name,
                    formatShortDate(item.created_at),
                  ].filter(Boolean);
                  return (
                    <TouchableOpacity
                      key={item.id}
                      style={styles.txRow}
                      onLongPress={() => confirmDeleteTx(item)}
                      activeOpacity={0.75}
                    >
                      <View style={[styles.txDot, { backgroundColor: '#EF4444' }]} />
                      <View style={styles.txMeta}>
                        <Text style={styles.txTitle} numberOfLines={1}>
                          {item.note || item.category || 'Expense'}
                        </Text>
                        <Text style={styles.txSub} numberOfLines={1}>
                          {subParts.join(' · ')}
                        </Text>
                      </View>
                      <Text style={styles.txAmount}>−{formatMoney(item.amount)}</Text>
                    </TouchableOpacity>
                  );
                })
              )}
            </View>
          </ScrollView>
        )}
      </View>

      {/* Add Income / Expense Modal */}
      <Modal
        visible={txModalType !== null}
        transparent
        animationType="slide"
        onRequestClose={() => setTxModalType(null)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalBackdrop}
        >
          <Pressable style={styles.modalDismiss} onPress={() => setTxModalType(null)} />
          <View style={styles.sheet}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>
                {txModalType === 'expense' ? 'Expense' : 'Income'}
              </Text>
              <TouchableOpacity onPress={() => setTxModalType(null)}>
                <Text style={styles.closeText}>✕</Text>
              </TouchableOpacity>
            </View>

            <TextInput
              style={styles.amountInput}
              placeholder="0.00"
              placeholderTextColor="#9CA3AF"
              keyboardType="decimal-pad"
              value={amountInput}
              onChangeText={setAmountInput}
              autoFocus
            />

            <Text style={styles.fieldLabel}>
              {txModalType === 'expense' ? 'Pay from' : 'Bank (optional)'}
            </Text>

            {accounts.length === 0 ? (
              <TouchableOpacity
                style={styles.emptyCard}
                onPress={() => setBankModalOpen(true)}
              >
                <Text style={styles.emptyText}>+ Add bank account</Text>
              </TouchableOpacity>
            ) : (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.bankPickerRow}
              >
                {txModalType === 'income' ? (
                  <TouchableOpacity
                    style={[
                      styles.bankChip,
                      selectedBankId === null && styles.bankChipSelected,
                    ]}
                    onPress={() => setSelectedBankId(null)}
                  >
                    <Text
                      style={[
                        styles.bankChipName,
                        selectedBankId === null && styles.bankChipTextSelected,
                      ]}
                    >
                      None
                    </Text>
                  </TouchableOpacity>
                ) : null}

                {accounts.map((acc) => {
                  const selected = selectedBankId === acc.id;
                  return (
                    <TouchableOpacity
                      key={acc.id}
                      style={[styles.bankChip, selected && styles.bankChipSelected]}
                      onPress={() => setSelectedBankId(acc.id)}
                    >
                      <Text
                        style={[
                          styles.bankChipName,
                          selected && styles.bankChipTextSelected,
                        ]}
                      >
                        {acc.name}
                      </Text>
                      <Text
                        style={[
                          styles.bankChipBal,
                          selected && styles.bankChipBalSelected,
                        ]}
                      >
                        {formatMoney(acc.balance)}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            )}

            {txModalType === 'expense' ? (
              <>
                <Text style={styles.fieldLabel}>Category</Text>
                <View style={styles.catGrid}>
                  {EXPENSE_CATEGORIES.map((cat) => {
                    const selected = selectedCategory === cat;
                    return (
                      <TouchableOpacity
                        key={cat}
                        style={[styles.catChip, selected && styles.catChipSelected]}
                        onPress={() => setSelectedCategory(cat)}
                        activeOpacity={0.75}
                      >
                        <Text
                          style={[
                            styles.catChipText,
                            selected && styles.catChipTextSelected,
                          ]}
                        >
                          {cat}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </>
            ) : null}

            <TextInput
              style={styles.noteInput}
              placeholder="Note"
              placeholderTextColor="#9CA3AF"
              value={noteInput}
              onChangeText={setNoteInput}
            />

            <TouchableOpacity
              style={[
                styles.saveBtn,
                submitting && styles.saveBtnDisabled,
                txModalType === 'expense' ? styles.saveExpense : styles.saveIncome,
              ]}
              onPress={handleSaveTransaction}
              disabled={submitting}
              activeOpacity={0.8}
            >
              <Text style={styles.saveBtnText}>
                {submitting ? 'Saving...' : 'Save'}
              </Text>
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Add Bank Account Modal */}
      <Modal
        visible={bankModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setBankModalOpen(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalBackdrop}
        >
          <Pressable style={styles.modalDismiss} onPress={() => setBankModalOpen(false)} />
          <View style={styles.sheet}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>New Bank</Text>
              <TouchableOpacity onPress={() => setBankModalOpen(false)}>
                <Text style={styles.closeText}>✕</Text>
              </TouchableOpacity>
            </View>

            <TextInput
              style={styles.noteInput}
              placeholder="Bank name"
              placeholderTextColor="#9CA3AF"
              value={bankNameInput}
              onChangeText={setBankNameInput}
              autoFocus
            />

            <TextInput
              style={styles.noteInput}
              placeholder="Balance (0.00)"
              placeholderTextColor="#9CA3AF"
              keyboardType="decimal-pad"
              value={bankBalanceInput}
              onChangeText={setBankBalanceInput}
            />

            <TouchableOpacity
              style={[styles.saveBtn, styles.saveDark, submitting && styles.saveBtnDisabled]}
              onPress={handleAddBank}
              disabled={submitting}
              activeOpacity={0.8}
            >
              <Text style={styles.saveBtnText}>{submitting ? 'Adding...' : 'Add'}</Text>
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: '#F8F9FA',
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F8F9FA',
  },
  shell: {
    flex: 1,
    width: '100%',
    maxWidth: 460,
    alignSelf: 'center',
    paddingHorizontal: 20,
    paddingTop: Platform.OS === 'android' ? 40 : 12,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  tabSwitch: {
    flexDirection: 'row',
    backgroundColor: '#ECEEF2',
    borderRadius: 999,
    padding: 3,
  },
  tabBtn: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
  },
  tabBtnActive: {
    backgroundColor: '#FFFFFF',
  },
  tabText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#6B7280',
  },
  tabTextActive: {
    color: '#111827',
  },
  header: {
    paddingVertical: 12,
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
    color: '#6B7280',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  totalAmount: {
    fontSize: 40,
    fontWeight: '700',
    color: '#111827',
    marginTop: 4,
    letterSpacing: -1,
    fontVariant: ['tabular-nums'],
  },
  pillsRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
  },
  pill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  pillIncome: {
    backgroundColor: '#ECFDF5',
  },
  pillIncomeText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#059669',
    fontVariant: ['tabular-nums'],
  },
  pillExpense: {
    backgroundColor: '#FEF2F2',
  },
  pillExpenseText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#DC2626',
    fontVariant: ['tabular-nums'],
  },
  errorBanner: {
    marginTop: 8,
    fontSize: 12,
    color: '#DC2626',
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 22,
  },
  actionBtn: {
    flex: 1,
    height: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  incomeBtn: {
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#D1FAE5',
  },
  incomeBtnText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#059669',
  },
  expenseBtn: {
    backgroundColor: '#111827',
  },
  expenseBtnText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  section: {
    marginBottom: 20,
  },
  flexSection: {
    flex: 1,
    marginBottom: 0,
  },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: '600',
    color: '#6B7280',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  addChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  addChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#111827',
  },
  bankScroll: {
    gap: 10,
    paddingRight: 8,
  },
  bankCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 14,
    minWidth: 138,
    borderWidth: 1,
    borderColor: '#ECEEF2',
  },
  bankName: {
    fontSize: 13,
    fontWeight: '500',
    color: '#6B7280',
    marginBottom: 6,
  },
  bankBalance: {
    fontSize: 18,
    fontWeight: '700',
    color: '#111827',
    fontVariant: ['tabular-nums'],
  },
  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    paddingVertical: 16,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderStyle: 'dashed',
  },
  emptyText: {
    fontSize: 14,
    fontWeight: '500',
    color: '#6B7280',
  },
  txList: {
    paddingBottom: 28,
    gap: 8,
  },
  emptyListContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingBottom: 40,
  },
  emptyMuted: {
    fontSize: 14,
    color: '#9CA3AF',
  },
  txRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderWidth: 1,
    borderColor: '#ECEEF2',
  },
  txDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 12,
  },
  txMeta: {
    flex: 1,
    marginRight: 10,
  },
  txTitle: {
    fontSize: 15,
    fontWeight: '500',
    color: '#111827',
  },
  txSub: {
    fontSize: 12,
    color: '#9CA3AF',
    marginTop: 2,
  },
  txAmount: {
    fontSize: 15,
    fontWeight: '600',
    color: '#111827',
    fontVariant: ['tabular-nums'],
  },
  reportScroll: {
    paddingTop: 6,
    paddingBottom: 32,
  },
  filterRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 10,
  },
  catFilterScroll: {
    gap: 8,
    paddingBottom: 14,
  },
  filterPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  filterPillActive: {
    backgroundColor: '#111827',
    borderColor: '#111827',
  },
  filterPillText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#6B7280',
  },
  filterPillTextActive: {
    color: '#FFFFFF',
  },
  customDateRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 10,
  },
  dateInput: {
    flex: 1,
    height: 40,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    paddingHorizontal: 12,
    fontSize: 13,
    color: '#111827',
  },
  reportTotalCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#ECEEF2',
    marginBottom: 12,
  },
  reportTotalHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  reportCount: {
    fontSize: 12,
    color: '#9CA3AF',
    fontWeight: '500',
  },
  reportTotalAmount: {
    fontSize: 32,
    fontWeight: '700',
    color: '#111827',
    marginTop: 6,
    letterSpacing: -0.8,
    fontVariant: ['tabular-nums'],
  },
  breakdownCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#ECEEF2',
    gap: 12,
    marginBottom: 12,
  },
  breakdownRow: {
    gap: 6,
  },
  breakdownHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  breakdownCat: {
    fontSize: 13,
    fontWeight: '500',
    color: '#374151',
  },
  breakdownAmt: {
    fontSize: 13,
    fontWeight: '600',
    color: '#111827',
    fontVariant: ['tabular-nums'],
  },
  barTrack: {
    height: 5,
    borderRadius: 3,
    backgroundColor: '#F3F4F6',
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    borderRadius: 3,
    backgroundColor: '#111827',
  },
  emptyReportBox: {
    paddingVertical: 32,
    alignItems: 'center',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(17, 24, 39, 0.35)',
    justifyContent: 'flex-end',
  },
  modalDismiss: {
    flex: 1,
  },
  sheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: Platform.OS === 'ios' ? 34 : 24,
    maxWidth: 460,
    width: '100%',
    alignSelf: 'center',
  },
  sheetHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#E5E7EB',
    alignSelf: 'center',
    marginBottom: 14,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  sheetTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#111827',
  },
  closeText: {
    fontSize: 18,
    color: '#9CA3AF',
    padding: 4,
  },
  amountInput: {
    fontSize: 36,
    fontWeight: '700',
    color: '#111827',
    textAlign: 'center',
    paddingVertical: 12,
    marginBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
    fontVariant: ['tabular-nums'],
  },
  fieldLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#6B7280',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: 8,
  },
  bankPickerRow: {
    gap: 8,
    marginBottom: 14,
  },
  bankChip: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: '#F3F4F6',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    minWidth: 92,
  },
  bankChipSelected: {
    backgroundColor: '#111827',
    borderColor: '#111827',
  },
  bankChipName: {
    fontSize: 13,
    fontWeight: '600',
    color: '#111827',
  },
  bankChipTextSelected: {
    color: '#FFFFFF',
  },
  bankChipBal: {
    fontSize: 11,
    color: '#6B7280',
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },
  bankChipBalSelected: {
    color: '#D1D5DB',
  },
  catGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 14,
  },
  catChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: '#F3F4F6',
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  catChipSelected: {
    backgroundColor: '#111827',
    borderColor: '#111827',
  },
  catChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#374151',
  },
  catChipTextSelected: {
    color: '#FFFFFF',
  },
  noteInput: {
    height: 46,
    borderRadius: 12,
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    paddingHorizontal: 14,
    fontSize: 15,
    color: '#111827',
    marginBottom: 12,
  },
  saveBtn: {
    height: 50,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  saveIncome: {
    backgroundColor: '#059669',
  },
  saveExpense: {
    backgroundColor: '#111827',
  },
  saveDark: {
    backgroundColor: '#111827',
  },
  saveBtnDisabled: {
    opacity: 0.6,
  },
  saveBtnText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#FFFFFF',
  },
});
