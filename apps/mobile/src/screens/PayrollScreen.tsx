import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { PERMISSIONS, hasAnyPermission } from '@dgyard/shared';
import { EmptyNotice, SegmentedControl, StatusPill } from '../components/IosUi';
import { mobileApiFetch } from '../lib/api';
import { COLORS, RADIUS, commonStyles } from '../lib/theme';
import type { MobileSessionUser } from '../lib/types';

interface PayslipItem {
  id: string;
  memberId: string;
  daysInMonth: number;
  presentDays: number;
  lateDays: number;
  halfDays: number;
  weekOffDays: number;
  holidayDays: number;
  absentDays: number;
  payableDays: number;
  baseMonthlySalary: number;
  earnedBaseSalary: number;
  overtimeMinutes: number;
  overtimePay: number;
  bonusAmount: number;
  deductionAmount: number;
  netSalary: number;
  paymentStatus: string;
  paymentMode: string | null;
  paymentRef: string | null;
  remarks: string | null;
  isManuallyAdjusted?: boolean;
  payrollRun?: { month: number; year: number; status: string };
  staff?: {
    fullName: string;
    mobile: string;
    roleName: string;
    bankAccountNumber: string | null;
    bankIfsc: string | null;
    bankName: string | null;
    upiId: string | null;
  };
}

interface PayrollRunData {
  id: string;
  month: number;
  year: number;
  status: string;
  totalNetPay: number;
  payslips: PayslipItem[];
}

const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

export function PayrollScreen({
  user,
  online,
}: {
  user: MobileSessionUser;
  online: boolean;
}) {
  const canManage = user.permissions.includes(PERMISSIONS.STAFF_MANAGE);
  const canViewTeam = hasAnyPermission(user.permissions, [
    PERMISSIONS.STAFF_MANAGE,
    PERMISSIONS.STAFF_VIEW,
    PERMISSIONS.ACCOUNTING_VIEW,
  ]);

  const now = new Date();
  const [tab, setTab] = useState<'team' | 'mine'>(canViewTeam ? 'team' : 'mine');
  const [year, setYear] = useState(now.getUTCFullYear());
  const [month, setMonth] = useState(now.getUTCMonth() + 1);
  const [run, setRun] = useState<PayrollRunData | null>(null);
  const [mySlips, setMySlips] = useState<PayslipItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [editItem, setEditItem] = useState<PayslipItem | null>(null);
  const [daysInput, setDaysInput] = useState('0');
  const [baseSalaryInput, setBaseSalaryInput] = useState('0');
  const [bonusInput, setBonusInput] = useState('0');
  const [otInput, setOtInput] = useState('0');
  const [dedInput, setDedInput] = useState('0');
  const [remarksInput, setRemarksInput] = useState('');

  const [payItem, setPayItem] = useState<PayslipItem | null>(null);
  const [payMode, setPayMode] = useState<'UPI' | 'NEFT_RTGS' | 'CASH' | 'CHEQUE'>('UPI');
  const [payRef, setPayRef] = useState('');

  const loadData = useCallback(async () => {
    if (!online) return;
    setLoading(true);
    setError(null);
    try {
      if (tab === 'team' && canViewTeam) {
        const res = await mobileApiFetch<PayrollRunData | null>(
          `/payroll?year=${year}&month=${month}`,
        );
        setRun(res);
      } else {
        const list = await mobileApiFetch<PayslipItem[]>('/payroll/my');
        setMySlips(list);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load payroll');
    } finally {
      setLoading(false);
    }
  }, [online, tab, canViewTeam, year, month]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  function stepMonth(delta: number) {
    let nextMonth = month + delta;
    let nextYear = year;
    if (nextMonth < 1) {
      nextMonth = 12;
      nextYear -= 1;
    } else if (nextMonth > 12) {
      nextMonth = 1;
      nextYear += 1;
    }
    setMonth(nextMonth);
    setYear(nextYear);
  }

  async function handleGenerate() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await mobileApiFetch<PayrollRunData>('/payroll/generate', {
        method: 'POST',
        body: JSON.stringify({ year, month }),
      });
      setRun(res);
      setNotice(`Calculated ${MONTHS[month - 1]} ${year} salaries automatically.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Payroll generation failed');
    } finally {
      setBusy(false);
    }
  }

  function handleMobileDaysChange(val: string) {
    setDaysInput(val);
    if (!editItem || editItem.daysInMonth <= 0) return;
    const days = Number(val);
    if (Number.isFinite(days) && days >= 0) {
      const clamped = Math.min(editItem.daysInMonth, days);
      const calcBase =
        Math.round(editItem.baseMonthlySalary * (clamped / editItem.daysInMonth) * 100) / 100;
      setBaseSalaryInput(String(calcBase));
    }
  }

  function applyMobileFullSalary() {
    if (!editItem) return;
    setDaysInput(String(editItem.daysInMonth));
    setBaseSalaryInput(String(editItem.baseMonthlySalary));
    setDedInput('0');
    if (!remarksInput.trim()) {
      setRemarksInput('Approved full salary (extended evening hours offset late arrival)');
    }
  }

  async function handleSaveAdjust() {
    if (!editItem) return;
    setBusy(true);
    setError(null);
    try {
      await mobileApiFetch(`/payroll/payslips/${editItem.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          payableDays: Math.min(editItem.daysInMonth, Math.max(0, Number(daysInput || 0))),
          earnedBaseSalary: Math.max(0, Number(baseSalaryInput || 0)),
          bonusAmount: Math.max(0, Number(bonusInput || 0)),
          overtimePay: Math.max(0, Number(otInput || 0)),
          deductionAmount: Math.max(0, Number(dedInput || 0)),
          remarks: remarksInput.trim(),
        }),
      });
      setEditItem(null);
      setNotice('Staff salary updated and recalculated.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update payslip');
    } finally {
      setBusy(false);
    }
  }

  async function handleMarkPaid() {
    if (!payItem) return;
    setBusy(true);
    setError(null);
    try {
      await mobileApiFetch(`/payroll/payslips/${payItem.id}/pay`, {
        method: 'POST',
        body: JSON.stringify({
          paymentMode: payMode,
          paymentRef: payRef.trim() || undefined,
        }),
      });
      setPayItem(null);
      setPayRef('');
      setNotice('Salary marked PAID.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to mark paid');
    } finally {
      setBusy(false);
    }
  }

  async function shareSlip(p: PayslipItem) {
    const label = p.payrollRun
      ? `${MONTHS[p.payrollRun.month - 1]} ${p.payrollRun.year}`
      : `${MONTHS[month - 1]} ${year}`;
    const msg = [
      `Salary Payslip — ${user.business.name}`,
      `Period: ${label}`,
      `Staff: ${p.staff?.fullName ?? user.fullName}`,
      `Payable: ${p.payableDays}/${p.daysInMonth} days (${p.presentDays}P, ${p.weekOffDays}WO, ${p.holidayDays}Hol, ${p.absentDays}Abs)`,
      `Base Earned: ₹${p.earnedBaseSalary.toLocaleString('en-IN')}`,
      `OT Pay: ₹${p.overtimePay.toLocaleString('en-IN')}`,
      `Bonus: ₹${p.bonusAmount.toLocaleString('en-IN')}`,
      `Deduction: -₹${p.deductionAmount.toLocaleString('en-IN')}`,
      `Net Salary: ₹${p.netSalary.toLocaleString('en-IN')} (${p.paymentStatus})`,
    ].join('\n');
    await Share.share({ message: msg });
  }

  return (
    <ScrollView style={commonStyles.screen} contentContainerStyle={commonStyles.content}>
      {canViewTeam && (
        <SegmentedControl
          value={tab}
          onChange={setTab}
          options={[
            { key: 'team', label: 'Team Payroll' },
            { key: 'mine', label: 'My Payslips' },
          ]}
        />
      )}

      {!online ? (
        <View style={commonStyles.errorBanner}>
          <Text style={commonStyles.errorText}>Connect to internet to view or calculate live payroll.</Text>
        </View>
      ) : null}
      {error ? (
        <View style={commonStyles.errorBanner}>
          <Text style={commonStyles.errorText}>{error}</Text>
        </View>
      ) : null}
      {notice ? (
        <View style={commonStyles.successBanner}>
          <Text style={commonStyles.successText}>{notice}</Text>
        </View>
      ) : null}

      {tab === 'team' && canViewTeam ? (
        <>
          <View style={commonStyles.card}>
            <View style={styles.rowBetween}>
              <TouchableOpacity onPress={() => stepMonth(-1)} style={styles.monthBtn}>
                <Text style={styles.monthBtnTxt}>‹ Prev</Text>
              </TouchableOpacity>
              <Text style={styles.monthLabel}>
                {MONTHS[month - 1]} {year}
              </Text>
              <TouchableOpacity onPress={() => stepMonth(1)} style={styles.monthBtn}>
                <Text style={styles.monthBtnTxt}>Next ›</Text>
              </TouchableOpacity>
            </View>
            {canManage && (
              <TouchableOpacity
                onPress={() => void handleGenerate()}
                disabled={busy || !online}
                style={[commonStyles.primaryBtn, { marginTop: 10 }]}
              >
                {busy ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={commonStyles.primaryBtnText}>
                    {run ? 'Recalculate from Attendance & Holidays' : 'Generate Monthly Payroll'}
                  </Text>
                )}
              </TouchableOpacity>
            )}
            {run && (
              <Text style={styles.totalText}>
                Total Net Payable: ₹{run.totalNetPay.toLocaleString('en-IN')} ({run.payslips.length} staff)
              </Text>
            )}
          </View>

          {loading ? (
            <ActivityIndicator color={COLORS.primary} style={{ marginTop: 20 }} />
          ) : !run || run.payslips.length === 0 ? (
            <EmptyNotice title="No payroll generated for this month" subtitle="Tap Generate above to compute salaries." />
          ) : (
            run.payslips.map((p) => (
              <View key={p.id} style={commonStyles.card}>
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.name}>{p.staff?.fullName}</Text>
                    <Text style={styles.sub}>
                      {p.staff?.roleName} • {p.payableDays}/{p.daysInMonth} payable days ({p.presentDays}P / {p.weekOffDays}WO / {p.holidayDays}Hol / {p.absentDays}Abs)
                    </Text>
                  </View>
                  <StatusPill
                    label={p.paymentStatus}
                    tone={p.paymentStatus === 'PAID' ? 'emerald' : 'amber'}
                  />
                </View>

                <View style={styles.figuresRow}>
                  <Text style={styles.fig}>Base: ₹{p.earnedBaseSalary.toLocaleString('en-IN')}</Text>
                  <Text style={styles.fig}>OT: ₹{p.overtimePay.toLocaleString('en-IN')}</Text>
                  <Text style={styles.fig}>Bonus: ₹{p.bonusAmount.toLocaleString('en-IN')}</Text>
                </View>

                <View style={styles.rowBetween}>
                  <Text style={styles.net}>Net: ₹{p.netSalary.toLocaleString('en-IN')}</Text>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <TouchableOpacity onPress={() => void shareSlip(p)} style={styles.smallBtn}>
                      <Text style={styles.smallBtnTxt}>Share</Text>
                    </TouchableOpacity>
                    {canManage && p.paymentStatus !== 'PAID' && (
                      <>
                        <TouchableOpacity
                          onPress={() => {
                            setEditItem(p);
                            setDaysInput(String(p.payableDays));
                            setBaseSalaryInput(String(p.earnedBaseSalary));
                            setBonusInput(String(p.bonusAmount));
                            setOtInput(String(p.overtimePay));
                            setDedInput(String(p.deductionAmount));
                            setRemarksInput(p.remarks ?? '');
                          }}
                          style={styles.smallBtn}
                        >
                          <Text style={styles.smallBtnTxt}>Edit Salary</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => setPayItem(p)}
                          style={[styles.smallBtn, { backgroundColor: COLORS.emeraldSoft }]}
                        >
                          <Text style={[styles.smallBtnTxt, { color: COLORS.emerald }]}>Pay</Text>
                        </TouchableOpacity>
                      </>
                    )}
                  </View>
                </View>

                {(p.staff?.upiId || p.staff?.bankAccountNumber) && (
                  <Text style={styles.bankLine}>
                    {p.staff.upiId ? `UPI: ${p.staff.upiId}` : ''}
                    {p.staff.upiId && p.staff.bankAccountNumber ? ' • ' : ''}
                    {p.staff.bankAccountNumber
                      ? `A/C: ••••${p.staff.bankAccountNumber.slice(-4)} (${p.staff.bankIfsc || ''})`
                      : ''}
                  </Text>
                )}
              </View>
            ))
          )}
        </>
      ) : loading ? (
        <ActivityIndicator color={COLORS.primary} style={{ marginTop: 20 }} />
      ) : mySlips.length === 0 ? (
        <EmptyNotice title="No payslips available yet" />
      ) : (
        mySlips.map((p) => (
          <View key={p.id} style={commonStyles.card}>
            <View style={styles.rowBetween}>
              <Text style={styles.name}>
                {p.payrollRun ? `${MONTHS[p.payrollRun.month - 1]} ${p.payrollRun.year}` : 'Payslip'}
              </Text>
              <StatusPill
                label={p.paymentStatus}
                tone={p.paymentStatus === 'PAID' ? 'emerald' : 'amber'}
              />
            </View>
            <Text style={[styles.net, { marginTop: 6 }]}>₹{p.netSalary.toLocaleString('en-IN')}</Text>
            <Text style={styles.sub}>
              Payable: {p.payableDays}/{p.daysInMonth}d • Base ₹{p.earnedBaseSalary} • OT ₹{p.overtimePay} • Bonus ₹{p.bonusAmount}
            </Text>
            <TouchableOpacity onPress={() => void shareSlip(p)} style={[styles.smallBtn, { alignSelf: 'flex-start', marginTop: 8 }]}>
              <Text style={styles.smallBtnTxt}>Share Payslip</Text>
            </TouchableOpacity>
          </View>
        ))
      )}

      <Modal visible={Boolean(editItem)} transparent animationType="slide">
        <View style={styles.modalBackdrop}>
          <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center' }}>
            <View style={styles.modalCard}>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.name}>Edit Staff Salary</Text>
                  <Text style={styles.sub}>
                    {editItem?.staff?.fullName} • Monthly ₹
                    {editItem?.baseMonthlySalary.toLocaleString('en-IN')}
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={applyMobileFullSalary}
                  style={[styles.smallBtn, { backgroundColor: COLORS.emeraldSoft }]}
                >
                  <Text style={[styles.smallBtnTxt, { color: COLORS.emerald }]}>
                    Full Pay
                  </Text>
                </TouchableOpacity>
              </View>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.label}>Payable Days (/{editItem?.daysInMonth})</Text>
                  <TextInput
                    style={styles.input}
                    keyboardType="numeric"
                    value={daysInput}
                    onChangeText={handleMobileDaysChange}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.label}>Earned Base (₹)</Text>
                  <TextInput
                    style={styles.input}
                    keyboardType="numeric"
                    value={baseSalaryInput}
                    onChangeText={setBaseSalaryInput}
                  />
                </View>
              </View>
              <Text style={styles.label}>Overtime Pay (₹)</Text>
              <TextInput style={styles.input} keyboardType="numeric" value={otInput} onChangeText={setOtInput} />
              <Text style={styles.label}>Bonus / Incentive (₹)</Text>
              <TextInput style={styles.input} keyboardType="numeric" value={bonusInput} onChangeText={setBonusInput} />
              <Text style={styles.label}>Deductions (₹)</Text>
              <TextInput style={styles.input} keyboardType="numeric" value={dedInput} onChangeText={setDedInput} />
              <Text style={styles.label}>Remarks</Text>
              <TextInput
                style={styles.input}
                value={remarksInput}
                onChangeText={setRemarksInput}
                placeholder="Reason (e.g. evening hours compensated)"
              />
              <View style={{ marginTop: 10, padding: 10, borderRadius: 8, backgroundColor: '#EFF6FF', flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={{ fontSize: 12, fontWeight: '700', color: '#1E40AF' }}>New Net Salary</Text>
                <Text style={{ fontSize: 14, fontWeight: '900', color: '#1E3A8A' }}>
                  ₹
                  {Math.max(
                    0,
                    Math.round(
                      ((Number(baseSalaryInput) || 0) +
                        (Number(otInput) || 0) +
                        (Number(bonusInput) || 0) -
                        (Number(dedInput) || 0)) *
                        100,
                    ) / 100,
                  ).toLocaleString('en-IN')}
                </Text>
              </View>
              <View style={styles.modalBtns}>
                <TouchableOpacity onPress={() => setEditItem(null)} style={styles.cancelBtn}>
                  <Text style={styles.cancelTxt}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => void handleSaveAdjust()} style={styles.saveBtn}>
                  <Text style={styles.saveTxt}>Save Salary</Text>
                </TouchableOpacity>
              </View>
            </View>
          </ScrollView>
        </View>
      </Modal>

      <Modal visible={Boolean(payItem)} transparent animationType="slide">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.name}>Confirm Salary Payout</Text>
            <Text style={styles.net}>₹{payItem?.netSalary.toLocaleString('en-IN')}</Text>
            <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', marginVertical: 10 }}>
              {(['UPI', 'NEFT_RTGS', 'CASH', 'CHEQUE'] as const).map((m) => (
                <TouchableOpacity
                  key={m}
                  onPress={() => setPayMode(m)}
                  style={[styles.modeChip, payMode === m && styles.modeChipActive]}
                >
                  <Text style={[styles.modeChipTxt, payMode === m && { color: '#FFF' }]}>{m}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <TextInput
              style={styles.input}
              value={payRef}
              onChangeText={setPayRef}
              placeholder="UTR / Reference (Optional)"
            />
            <View style={styles.modalBtns}>
              <TouchableOpacity onPress={() => setPayItem(null)} style={styles.cancelBtn}>
                <Text style={styles.cancelTxt}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => void handleMarkPaid()} style={[styles.saveBtn, { backgroundColor: COLORS.emerald }]}>
                <Text style={styles.saveTxt}>Mark Paid</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  monthBtn: { paddingHorizontal: 12, paddingVertical: 6, backgroundColor: '#F1F5F9', borderRadius: 8 },
  monthBtnTxt: { fontSize: 12, fontWeight: '700', color: COLORS.text },
  monthLabel: { fontSize: 16, fontWeight: '800', color: COLORS.text },
  totalText: { marginTop: 8, fontSize: 13, fontWeight: '700', color: COLORS.primary, textAlign: 'center' },
  name: { fontSize: 15, fontWeight: '800', color: COLORS.text },
  sub: { fontSize: 11, color: COLORS.muted, marginTop: 2 },
  figuresRow: { flexDirection: 'row', justifyContent: 'space-between', marginVertical: 8, backgroundColor: '#F8FAFC', padding: 8, borderRadius: 8 },
  fig: { fontSize: 11, fontWeight: '700', color: COLORS.text },
  net: { fontSize: 17, fontWeight: '900', color: COLORS.text },
  bankLine: { fontSize: 11, color: COLORS.sky, marginTop: 6, fontWeight: '600' },
  smallBtn: { backgroundColor: '#F1F5F9', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
  smallBtnTxt: { fontSize: 11, fontWeight: '700', color: COLORS.text },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.55)', justifyContent: 'center', padding: 20 },
  modalCard: { backgroundColor: '#FFF', borderRadius: RADIUS.lg, padding: 18 },
  label: { fontSize: 11, fontWeight: '700', color: COLORS.muted, marginTop: 8 },
  input: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 10, padding: 10, marginTop: 4, fontSize: 14 },
  modalBtns: { flexDirection: 'row', gap: 10, marginTop: 14 },
  cancelBtn: { flex: 1, paddingVertical: 11, borderRadius: 10, backgroundColor: '#F1F5F9', alignItems: 'center' },
  cancelTxt: { fontWeight: '700', color: COLORS.text },
  saveBtn: { flex: 1, paddingVertical: 11, borderRadius: 10, backgroundColor: COLORS.primary, alignItems: 'center' },
  saveTxt: { fontWeight: '800', color: '#FFF' },
  modeChip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, backgroundColor: '#F1F5F9' },
  modeChipActive: { backgroundColor: COLORS.primary },
  modeChipTxt: { fontSize: 11, fontWeight: '700', color: COLORS.text },
});
