import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { PERMISSIONS } from '@dgyard/shared';
import { EmptyNotice, SegmentedControl, StatusPill } from '../components/IosUi';
import { mobileApiFetch } from '../lib/api';
import { COLORS, RADIUS, commonStyles, formatInr, formatShortDate } from '../lib/theme';

interface BusinessExpenseRow {
  id: string;
  title: string;
  category: string;
  amount: number;
  expenseDate: string;
  notes: string | null;
}

interface StaffExpenseRow {
  id: string;
  category: string;
  amount: number;
  expenseDate: string;
  status: string;
  description: string | null;
  member?: { profile: { fullName: string } };
}

export function ExpensesScreen({
  online,
  permissions = [],
}: {
  online: boolean;
  permissions?: string[];
}) {
  const canViewBusiness = permissions.includes(PERMISSIONS.EXPENSES_VIEW);
  const canManage = permissions.includes(PERMISSIONS.EXPENSES_MANAGE);
  const [tab, setTab] = useState<'staff' | 'business'>('staff');
  const [staffClaims, setStaffClaims] = useState<StaffExpenseRow[]>([]);
  const [bizExpenses, setBizExpenses] = useState<BusinessExpenseRow[]>([]);

  const [category, setCategory] = useState('Travel');
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [notes, setNotes] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!online) return;
    try {
      const [biz, staff] = await Promise.all([
        canViewBusiness
          ? mobileApiFetch<{ expenses: BusinessExpenseRow[] }>('/expenses')
          : Promise.resolve({ expenses: [] }),
        mobileApiFetch<StaffExpenseRow[]>('/expenses/staff'),
      ]);
      setBizExpenses(biz.expenses || []);
      setStaffClaims(staff || []);
    } catch {
      // ignore if permission-limited
    }
  }, [online, canViewBusiness]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function handleSubmit() {
    setError(null);
    setSuccess(null);
    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setError('Enter valid expense amount.');
      return;
    }
    setBusy(true);
    try {
      if (tab === 'staff') {
        await mobileApiFetch('/expenses/staff', {
          method: 'POST',
          body: JSON.stringify({
            category: category.trim() || 'Travel',
            amount: amt,
            expenseDate: new Date().toISOString().slice(0, 10),
            description: notes.trim() || title.trim() || undefined,
          }),
        });
        setSuccess('Staff expense claim submitted.');
      } else {
        await mobileApiFetch('/expenses', {
          method: 'POST',
          body: JSON.stringify({
            title: title.trim() || category,
            category: category.trim() || 'Operations',
            amount: amt,
            expenseDate: new Date().toISOString().slice(0, 10),
            notes: notes.trim() || undefined,
          }),
        });
        setSuccess('Business expense recorded.');
      }
      setTitle('');
      setAmount('');
      setNotes('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Expense submission failed');
    } finally {
      setBusy(false);
    }
  }

  async function updateClaimStatus(id: string, status: 'APPROVED' | 'REJECTED') {
    setError(null);
    try {
      await mobileApiFetch(`/expenses/staff/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      setSuccess(`Claim marked ${status}.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed');
    }
  }

  return (
    <ScrollView style={commonStyles.screen} contentContainerStyle={commonStyles.content}>
      {canViewBusiness && (
        <SegmentedControl
          value={tab}
          onChange={setTab}
          options={[
            { key: 'staff', label: `Staff Claims (${staffClaims.length})` },
            { key: 'business', label: `Business (${bizExpenses.length})` },
          ]}
        />
      )}

      {error ? (
        <View style={commonStyles.errorBanner}>
          <Text style={commonStyles.errorText}>{error}</Text>
        </View>
      ) : null}
      {success ? (
        <View style={commonStyles.successBanner}>
          <Text style={commonStyles.successText}>{success}</Text>
        </View>
      ) : null}

      {(tab === 'staff' || canManage) && (
        <View style={commonStyles.card}>
          <Text style={commonStyles.cardTitle}>
            {tab === 'staff' ? 'Submit Staff Expense Claim' : 'Record Business Expense'}
          </Text>
          <View style={{ gap: 10 }}>
            {tab === 'business' && (
              <View>
                <Text style={commonStyles.label}>Title *</Text>
                <TextInput value={title} onChangeText={setTitle} placeholder="e.g. Shop Electricity Bill" style={commonStyles.input} />
              </View>
            )}
            <View style={styles.rowGap}>
              <View style={{ flex: 1 }}>
                <Text style={commonStyles.label}>Category</Text>
                <TextInput value={category} onChangeText={setCategory} placeholder="Travel / Fuel / Rent" style={commonStyles.input} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={commonStyles.label}>Amount (₹) *</Text>
                <TextInput value={amount} onChangeText={setAmount} keyboardType="numeric" placeholder="0.00" style={commonStyles.input} />
              </View>
            </View>
            <View>
              <Text style={commonStyles.label}>Notes</Text>
              <TextInput value={notes} onChangeText={setNotes} placeholder="Details / receipt ref..." style={commonStyles.input} />
            </View>
            <TouchableOpacity
              onPress={() => void handleSubmit()}
              disabled={busy || !online}
              style={commonStyles.primaryBtn}
            >
              {busy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={commonStyles.primaryBtnText}>Save Expense</Text>}
            </TouchableOpacity>
          </View>
        </View>
      )}

      {tab === 'staff' ? (
        staffClaims.length === 0 ? (
          <EmptyNotice title="No staff claims" />
        ) : (
          staffClaims.map((c) => (
            <View key={c.id} style={commonStyles.card}>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.title}>
                    {c.category} {c.member ? `• ${c.member.profile.fullName}` : ''}
                  </Text>
                  <Text style={styles.sub}>
                    {formatShortDate(c.expenseDate)}
                    {c.description ? ` • ${c.description}` : ''}
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 4 }}>
                  <Text style={styles.amt}>{formatInr(c.amount)}</Text>
                  <StatusPill
                    label={c.status}
                    tone={c.status === 'APPROVED' ? 'emerald' : c.status === 'REJECTED' ? 'rose' : 'amber'}
                  />
                </View>
              </View>
              {canManage && online && c.status === 'PENDING' && (
                <View style={styles.actRow}>
                  <TouchableOpacity
                    onPress={() => void updateClaimStatus(c.id, 'APPROVED')}
                    style={[styles.actBtn, { backgroundColor: COLORS.emeraldSoft }]}
                  >
                    <Text style={{ color: COLORS.emerald, fontWeight: '700', fontSize: 12 }}>Approve</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => void updateClaimStatus(c.id, 'REJECTED')}
                    style={[styles.actBtn, { backgroundColor: COLORS.roseSoft }]}
                  >
                    <Text style={{ color: COLORS.rose, fontWeight: '700', fontSize: 12 }}>Reject</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          ))
        )
      ) : bizExpenses.length === 0 ? (
        <EmptyNotice title="No business expenses" />
      ) : (
        bizExpenses.map((e) => (
          <View key={e.id} style={commonStyles.card}>
            <View style={styles.rowBetween}>
              <View style={{ flex: 1 }}>
                <Text style={styles.title}>{e.title}</Text>
                <Text style={styles.sub}>
                  {e.category} • {formatShortDate(e.expenseDate)}
                </Text>
              </View>
              <Text style={styles.amt}>{formatInr(e.amount)}</Text>
            </View>
          </View>
        ))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 },
  rowGap: { flexDirection: 'row', gap: 10 },
  title: { fontSize: 14, fontWeight: '700', color: COLORS.text },
  sub: { fontSize: 11, color: COLORS.muted, marginTop: 2 },
  amt: { fontSize: 15, fontWeight: '800', color: COLORS.text },
  actRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  actBtn: { flex: 1, borderRadius: RADIUS.md, paddingVertical: 8, alignItems: 'center' },
});
