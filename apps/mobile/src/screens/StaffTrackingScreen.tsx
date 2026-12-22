import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Linking,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import * as Location from 'expo-location';
import {
  PERMISSIONS,
  ROLE_METADATA,
  USER_ROLES,
  WEEK_DAYS,
  hasAnyPermission,
  type UserRoleCode,
  type WeekDay,
} from '@dgyard/shared';
import { EmptyNotice, SegmentedControl, StatusPill } from '../components/IosUi';
import { mobileApiFetch } from '../lib/api';
import { requestForegroundLocationWithDisclosure } from '../lib/location-permission';
import { enqueueOfflineAction } from '../lib/offline-db';
import { COLORS, RADIUS, commonStyles, formatShortDate } from '../lib/theme';

interface StaffRow {
  id: string;
  isActive: boolean;
  shiftStart?: string;
  shiftEnd?: string;
  weekOffDays?: string[];
  monthlySalary?: number;
  overtimeHourlyRate?: number;
  bankAccountNumber?: string | null;
  bankIfsc?: string | null;
  bankName?: string | null;
  upiId?: string | null;
  profile: { fullName: string; mobile: string; email: string | null };
  role: { name: string; code: UserRoleCode };
}

interface TeamTrackingRow {
  memberId: string;
  fullName: string;
  roleName: string;
  attendanceStatus?: string;
  onDuty?: boolean;
  latestLocation: {
    latitude: number;
    longitude: number;
    recordedAt: string;
  } | null;
  routePoints?: Array<{ latitude: number; longitude: number; recordedAt: string }>;
}

interface HolidayRow {
  id: string;
  holidayDate: string;
  name: string;
  holidayType: string;
  isPaid: boolean;
}

interface AttendanceDashboardLite {
  records: Array<{
    memberId: string;
    checkInAt: string | null;
    checkOutAt: string | null;
    checkInLat: number | null;
    checkInLng: number | null;
    checkOutLat: number | null;
    checkOutLng: number | null;
    photos: Array<{
      id: string;
      photoType: string;
      photoDataUrl: string | null;
      capturedAt: string;
    }>;
  }>;
  absentStaff: Array<{
    memberId: string;
    fullName: string;
    roleName: string;
    autoStatus: string;
  }>;
}

const WEEKDAY_SHORT: Record<WeekDay, string> = {
  SUNDAY: 'Sun',
  MONDAY: 'Mon',
  TUESDAY: 'Tue',
  WEDNESDAY: 'Wed',
  THURSDAY: 'Thu',
  FRIDAY: 'Fri',
  SATURDAY: 'Sat',
};

export function StaffTrackingScreen({
  online,
  permissions = [],
  initialTab = 'staff',
  onQueueUpdated,
}: {
  online: boolean;
  permissions?: string[];
  initialTab?: 'staff' | 'tracking' | 'holidays';
  onQueueUpdated: () => Promise<void>;
}) {
  const canViewStaff = hasAnyPermission(permissions, [
    PERMISSIONS.STAFF_VIEW,
    PERMISSIONS.STAFF_MANAGE,
  ]);
  const canManage = permissions.includes(PERMISSIONS.STAFF_MANAGE);
  const canManageHolidays = permissions.includes(PERMISSIONS.SETTINGS_MANAGE);
  const canViewTeamGps = permissions.includes(PERMISSIONS.LOCATION_VIEW_TEAM);
  const canShareSelfGps = permissions.includes(PERMISSIONS.LOCATION_SHARE_SELF);
  const canViewHolidays = canViewStaff || canManageHolidays;

  const allowedTabKeys: Array<'staff' | 'tracking' | 'holidays'> = [
    ...(canViewStaff ? (['staff'] as const) : []),
    ...(canViewTeamGps ? (['tracking'] as const) : []),
    ...(canViewHolidays ? (['holidays'] as const) : []),
  ];
  const resolvedDefaultTab =
    allowedTabKeys.includes(initialTab) ? initialTab : (allowedTabKeys[0] ?? 'staff');

  const [tab, setTab] = useState<'staff' | 'tracking' | 'holidays'>(resolvedDefaultTab);
  const [staff, setStaff] = useState<StaffRow[]>([]);
  const [teamLocations, setTeamLocations] = useState<TeamTrackingRow[]>([]);
  const [holidays, setHolidays] = useState<HolidayRow[]>([]);

  const allowedTabs: Array<{ key: 'staff' | 'tracking' | 'holidays'; label: string }> = [
    ...(canViewStaff ? [{ key: 'staff' as const, label: `Staff (${staff.length})` }] : []),
    ...(canViewTeamGps
      ? [{ key: 'tracking' as const, label: `GPS Track (${teamLocations.length})` }]
      : []),
    ...(canViewHolidays ? [{ key: 'holidays' as const, label: `Holidays (${holidays.length})` }] : []),
  ];
  const [attendanceData, setAttendanceData] = useState<AttendanceDashboardLite | null>(null);
  const [previewPhoto, setPreviewPhoto] = useState<{ staffName: string; uri: string } | null>(null);
  const [pingBusy, setPingBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [staffModalOpen, setStaffModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [fullName, setFullName] = useState('');
  const [mobile, setMobile] = useState('');
  const [password, setPassword] = useState('');
  const [roleCode, setRoleCode] = useState<UserRoleCode>('SALES_REP');
  const [shiftStart, setShiftStart] = useState('09:00');
  const [shiftEnd, setShiftEnd] = useState('20:00');
  const [weekOffDays, setWeekOffDays] = useState<WeekDay[]>(['SUNDAY']);
  const [monthlySalary, setMonthlySalary] = useState('15000');
  const [upiId, setUpiId] = useState('');
  const [bankAccountNumber, setBankAccountNumber] = useState('');
  const [bankIfsc, setBankIfsc] = useState('');
  const [bankName, setBankName] = useState('');
  const [savingStaff, setSavingStaff] = useState(false);

  const [holDate, setHolDate] = useState(new Date().toISOString().slice(0, 10));
  const [holName, setHolName] = useState('');

  const loadData = useCallback(async () => {
    if (!online) return;
    const today = new Date().toISOString().slice(0, 10);
    const [st, tr, hl, att] = await Promise.allSettled([
      canViewStaff ? mobileApiFetch<StaffRow[]>('/staff') : Promise.resolve([]),
      canViewTeamGps
        ? mobileApiFetch<TeamTrackingRow[]>(`/tracking/team?date=${today}`)
        : Promise.resolve([]),
      canViewHolidays ? mobileApiFetch<HolidayRow[]>('/attendance/holidays') : Promise.resolve([]),
      canViewTeamGps
        ? mobileApiFetch<AttendanceDashboardLite>(`/attendance/dashboard?date=${today}`)
        : Promise.resolve(null),
    ]);
    if (st.status === 'fulfilled') setStaff(st.value);
    if (tr.status === 'fulfilled') setTeamLocations(tr.value);
    if (hl.status === 'fulfilled') setHolidays(hl.value);
    if (att.status === 'fulfilled' && att.value) setAttendanceData(att.value);
  }, [online, canViewStaff, canViewTeamGps, canViewHolidays]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  function openNewStaffModal() {
    setEditingId(null);
    setFullName('');
    setMobile('');
    setPassword('');
    setRoleCode('SALES_REP');
    setShiftStart('09:00');
    setShiftEnd('20:00');
    setWeekOffDays(['SUNDAY']);
    setMonthlySalary('15000');
    setUpiId('');
    setBankAccountNumber('');
    setBankIfsc('');
    setBankName('');
    setStaffModalOpen(true);
  }

  function openEditStaffModal(m: StaffRow) {
    setEditingId(m.id);
    setFullName(m.profile.fullName);
    setMobile(m.profile.mobile);
    setPassword('');
    setRoleCode(m.role.code);
    setShiftStart(m.shiftStart || '09:00');
    setShiftEnd(m.shiftEnd || '20:00');
    setWeekOffDays(
      m.weekOffDays && m.weekOffDays.length > 0 ? (m.weekOffDays as WeekDay[]) : ['SUNDAY'],
    );
    setMonthlySalary(String(m.monthlySalary ?? 0));
    setUpiId(m.upiId ?? '');
    setBankAccountNumber(m.bankAccountNumber ?? '');
    setBankIfsc(m.bankIfsc ?? '');
    setBankName(m.bankName ?? '');
    setStaffModalOpen(true);
  }

  async function handleSaveStaff() {
    if (!fullName.trim() || !mobile.trim()) {
      setErrorMsg('Name and mobile are required');
      return;
    }
    setSavingStaff(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const payload = {
        fullName: fullName.trim(),
        mobile: mobile.trim(),
        roleCode,
        shiftStart,
        shiftEnd,
        weekOffDays,
        monthlySalary: Math.max(0, Number(monthlySalary || 0)),
        upiId: upiId.trim() || undefined,
        bankAccountNumber: bankAccountNumber.trim() || undefined,
        bankIfsc: bankIfsc.trim().toUpperCase() || undefined,
        bankName: bankName.trim() || undefined,
      };
      if (editingId) {
        await mobileApiFetch(`/staff/${editingId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        setStatusMsg('Staff shift, week-off & salary updated.');
      } else {
        await mobileApiFetch('/staff', {
          method: 'POST',
          body: JSON.stringify({ ...payload, password: password || '123456', locationConsent: true }),
        });
        setStatusMsg('Staff account created with shift & salary settings.');
      }
      setStaffModalOpen(false);
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save staff');
    } finally {
      setSavingStaff(false);
    }
  }

  async function handleAddHoliday() {
    if (!holName.trim()) return;
    setErrorMsg(null);
    try {
      await mobileApiFetch('/attendance/holidays', {
        method: 'POST',
        body: JSON.stringify({
          holidayDate: holDate,
          name: holName.trim(),
          holidayType: 'FESTIVAL',
          isPaid: true,
        }),
      });
      setHolName('');
      setStatusMsg('Festival holiday saved.');
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save holiday');
    }
  }

  async function handleSendPing() {
    setPingBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const granted = await requestForegroundLocationWithDisclosure(
        'to record your active duty shift location check-in',
      );
      if (!granted) {
        setErrorMsg('Location permission is required for duty GPS ping.');
        return;
      }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const payload = {
        pings: [
          {
            recordedAt: new Date().toISOString(),
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
            accuracy: pos.coords.accuracy ?? undefined,
          },
        ],
      };

      if (online) {
        try {
          await mobileApiFetch('/tracking/pings', {
            method: 'POST',
            body: JSON.stringify(payload),
          });
          setStatusMsg('Duty GPS location logged to cloud.');
          await loadData();
          return;
        } catch {
          // fallback below
        }
      }
      await enqueueOfflineAction('LOCATION_PINGS', payload);
      await onQueueUpdated();
      setStatusMsg('GPS location ping queued offline.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to capture GPS');
    } finally {
      setPingBusy(false);
    }
  }

  if (allowedTabKeys.length === 0) {
    return (
      <ScrollView style={commonStyles.screen} contentContainerStyle={commonStyles.content}>
        <EmptyNotice
          title="Restricted Access"
          subtitle="Staff directory and live GPS map are visible only to the Company Owner."
        />
      </ScrollView>
    );
  }

  return (
    <ScrollView style={commonStyles.screen} contentContainerStyle={commonStyles.content}>
      {allowedTabs.length > 1 && (
        <SegmentedControl
          value={tab}
          onChange={setTab}
          options={allowedTabs}
        />
      )}

      {errorMsg ? (
        <View style={commonStyles.errorBanner}>
          <Text style={commonStyles.errorText}>{errorMsg}</Text>
        </View>
      ) : null}
      {statusMsg ? (
        <View style={commonStyles.successBanner}>
          <Text style={commonStyles.successText}>{statusMsg}</Text>
        </View>
      ) : null}

      {tab === 'tracking' && canShareSelfGps && (
        <View style={commonStyles.card}>
          <Text style={commonStyles.cardTitle}>My Duty GPS Check</Text>
          <TouchableOpacity
            onPress={() => void handleSendPing()}
            disabled={pingBusy}
            style={commonStyles.primaryBtn}
          >
            {pingBusy ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={commonStyles.primaryBtnText}>Send Live GPS Ping Now</Text>
            )}
          </TouchableOpacity>
        </View>
      )}

      {tab === 'staff' ? (
        <>
          {canManage && online && (
            <TouchableOpacity onPress={openNewStaffModal} style={[commonStyles.primaryBtn, { marginBottom: 10 }]}>
              <Text style={commonStyles.primaryBtnText}>+ Add Staff with Shift & Salary</Text>
            </TouchableOpacity>
          )}
          {staff.filter((m) => m.role.code !== 'OWNER').length === 0 ? (
            <EmptyNotice title="No staff records found" />
          ) : (
            staff
              .filter((m) => m.role.code !== 'OWNER')
              .map((m) => (
              <View key={m.id} style={commonStyles.card}>
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.name}>{m.profile.fullName}</Text>
                    <Text style={styles.sub}>
                      {m.role.name} • {m.profile.mobile}
                    </Text>
                    <Text style={styles.sub}>
                      Shift {m.shiftStart || '09:00'}–{m.shiftEnd || '20:00'} • Off:{' '}
                      {(m.weekOffDays?.length ? m.weekOffDays : ['SUNDAY'])
                        .map((d) => WEEKDAY_SHORT[d as WeekDay] ?? d)
                        .join(', ')}
                    </Text>
                    <Text style={[styles.sub, { color: COLORS.emerald, fontWeight: '700' }]}>
                      Salary: ₹{Number(m.monthlySalary ?? 0).toLocaleString('en-IN')}/mo
                      {m.upiId ? ` • ${m.upiId}` : ''}
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 6 }}>
                    <StatusPill label={m.isActive ? 'ACTIVE' : 'INACTIVE'} tone={m.isActive ? 'emerald' : 'slate'} />
                    {canManage && online && (
                      <TouchableOpacity onPress={() => openEditStaffModal(m)} style={styles.editBtn}>
                        <Text style={styles.editBtnTxt}>Edit</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              </View>
            ))
          )}
        </>
      ) : tab === 'tracking' ? (
        teamLocations.length === 0 ? (
          <EmptyNotice title="No team GPS logs today" />
        ) : (
          teamLocations.map((t) => {
            const attRec = attendanceData?.records.find((r) => r.memberId === t.memberId);
            const inPhoto = attRec?.photos?.find((p) => p.photoType === 'CHECK_IN' && p.photoDataUrl);
            const outPhoto = attRec?.photos?.find((p) => p.photoType === 'CHECK_OUT' && p.photoDataUrl);
            const mapLat = t.latestLocation?.latitude ?? attRec?.checkInLat ?? null;
            const mapLng = t.latestLocation?.longitude ?? attRec?.checkInLng ?? null;
            if (allowedTabKeys.length === 0) {
    return (
      <ScrollView style={commonStyles.screen} contentContainerStyle={commonStyles.content}>
        <EmptyNotice
          title="Restricted Access"
          subtitle="Staff directory and live GPS map are visible only to the Company Owner."
        />
      </ScrollView>
    );
  }

  return (
              <View key={t.memberId} style={commonStyles.card}>
                <View style={styles.rowBetween}>
                  {inPhoto?.photoDataUrl ? (
                    <TouchableOpacity
                      onPress={() => setPreviewPhoto({ staffName: `${t.fullName} (Check-In)`, uri: inPhoto.photoDataUrl! })}
                    >
                      <Image source={{ uri: inPhoto.photoDataUrl }} style={styles.thumb} />
                    </TouchableOpacity>
                  ) : null}
                  <View style={{ flex: 1 }}>
                    <Text style={styles.name}>{t.fullName}</Text>
                    <Text style={styles.sub}>
                      {t.roleName} • {t.latestLocation ? formatShortDate(t.latestLocation.recordedAt) : attRec?.checkInAt ? `In ${formatShortDate(attRec.checkInAt)}` : 'Not checked in'}
                    </Text>
                    {outPhoto?.photoDataUrl ? (
                      <TouchableOpacity
                        onPress={() => setPreviewPhoto({ staffName: `${t.fullName} (Check-Out)`, uri: outPhoto.photoDataUrl! })}
                        style={{ marginTop: 4 }}
                      >
                        <Text style={{ fontSize: 11, fontWeight: '700', color: COLORS.violet }}>
                          View Check-Out Selfie
                        </Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                  <StatusPill
                    label={t.onDuty ? 'ON DUTY' : t.latestLocation ? 'LOGGED' : t.attendanceStatus || 'OFF'}
                    tone={t.onDuty ? 'emerald' : t.latestLocation ? 'sky' : 'slate'}
                  />
                </View>
                {mapLat != null && mapLng != null && (
                  <TouchableOpacity
                    onPress={() =>
                      void Linking.openURL(
                        `https://www.google.com/maps/search/?api=1&query=${mapLat},${mapLng}`,
                      )
                    }
                    style={styles.mapBtn}
                  >
                    <Text style={styles.mapBtnTxt}>
                      Open Live Map ({t.routePoints?.length ?? 1} route pts) ↗
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            );
          })
        )
      ) : (
        <>
          {canManageHolidays && online && (
            <View style={commonStyles.card}>
              <Text style={commonStyles.cardTitle}>Add Festival / Paid Holiday</Text>
              <TextInput
                style={styles.input}
                value={holDate}
                onChangeText={setHolDate}
                placeholder="YYYY-MM-DD"
              />
              <TextInput
                style={styles.input}
                value={holName}
                onChangeText={setHolName}
                placeholder="Holiday Name (e.g. Diwali / Holi)"
              />
              <TouchableOpacity onPress={() => void handleAddHoliday()} style={[commonStyles.primaryBtn, { marginTop: 8 }]}>
                <Text style={commonStyles.primaryBtnText}>Save Paid Holiday</Text>
              </TouchableOpacity>
            </View>
          )}
          {holidays.length === 0 ? (
            <EmptyNotice title="No company holidays configured" subtitle="Staff week-offs are still paid automatically." />
          ) : (
            holidays.map((h) => (
              <View key={h.id} style={commonStyles.card}>
                <View style={styles.rowBetween}>
                  <View>
                    <Text style={styles.name}>{h.name}</Text>
                    <Text style={styles.sub}>
                      {h.holidayDate} • {h.holidayType}
                    </Text>
                  </View>
                  <StatusPill label={h.isPaid ? 'PAID' : 'UNPAID'} tone={h.isPaid ? 'emerald' : 'amber'} />
                </View>
              </View>
            ))
          )}
        </>
      )}

      <Modal visible={staffModalOpen} transparent animationType="slide">
        <View style={styles.modalBackdrop}>
          <ScrollView contentContainerStyle={styles.modalCard}>
            <Text style={styles.name}>{editingId ? 'Edit Staff Shift & Salary' : 'Add Staff Account'}</Text>
            <TextInput style={styles.input} placeholder="Full Name *" value={fullName} onChangeText={setFullName} />
            <TextInput style={styles.input} placeholder="Mobile Number *" keyboardType="phone-pad" value={mobile} onChangeText={setMobile} />
            {!editingId && (
              <TextInput style={styles.input} placeholder="Password (min 6 chars) *" secureTextEntry value={password} onChangeText={setPassword} />
            )}
            <Text style={styles.label}>Role</Text>
            <View style={styles.chipWrap}>
              {USER_ROLES.filter((code) => code !== 'OWNER').map((code) => (
                <TouchableOpacity
                  key={code}
                  onPress={() => setRoleCode(code)}
                  style={[styles.chip, roleCode === code && styles.chipActive]}
                >
                  <Text style={[styles.chipTxt, roleCode === code && { color: '#FFF' }]}>
                    {ROLE_METADATA[code].label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>Shift Start (HH:MM)</Text>
                <TextInput style={styles.input} value={shiftStart} onChangeText={setShiftStart} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>Shift End (HH:MM)</Text>
                <TextInput style={styles.input} value={shiftEnd} onChangeText={setShiftEnd} />
              </View>
            </View>
            <Text style={styles.label}>Weekly Off Day(s)</Text>
            <View style={styles.chipWrap}>
              {WEEK_DAYS.map((day) => {
                const active = weekOffDays.includes(day);
                if (allowedTabKeys.length === 0) {
    return (
      <ScrollView style={commonStyles.screen} contentContainerStyle={commonStyles.content}>
        <EmptyNotice
          title="Restricted Access"
          subtitle="Staff directory and live GPS map are visible only to the Company Owner."
        />
      </ScrollView>
    );
  }

  return (
                  <TouchableOpacity
                    key={day}
                    onPress={() =>
                      setWeekOffDays((prev) =>
                        prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day],
                      )
                    }
                    style={[styles.chip, active && styles.chipActive]}
                  >
                    <Text style={[styles.chipTxt, active && { color: '#FFF' }]}>{WEEKDAY_SHORT[day]}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <TextInput style={styles.input} placeholder="Monthly Salary (₹)" keyboardType="numeric" value={monthlySalary} onChangeText={setMonthlySalary} />
            <TextInput style={styles.input} placeholder="UPI ID (Optional)" value={upiId} onChangeText={setUpiId} />
            <TextInput style={styles.input} placeholder="Bank Account Number" value={bankAccountNumber} onChangeText={setBankAccountNumber} />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <TextInput style={[styles.input, { flex: 1 }]} placeholder="IFSC Code" value={bankIfsc} onChangeText={setBankIfsc} />
              <TextInput style={[styles.input, { flex: 1 }]} placeholder="Bank Name" value={bankName} onChangeText={setBankName} />
            </View>
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
              <TouchableOpacity onPress={() => setStaffModalOpen(false)} style={styles.cancelBtn}>
                <Text style={styles.cancelTxt}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => void handleSaveStaff()} disabled={savingStaff} style={styles.saveBtn}>
                <Text style={styles.saveTxt}>{savingStaff ? 'Saving...' : 'Save Staff'}</Text>
              </TouchableOpacity>
            </View>
          </ScrollView>
        </View>
      </Modal>
      <Modal visible={Boolean(previewPhoto)} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.name}>{previewPhoto?.staffName}</Text>
            {previewPhoto?.uri && (
              <Image
                source={{ uri: previewPhoto.uri }}
                style={{ width: '100%', height: 320, borderRadius: 12, marginTop: 10, backgroundColor: '#0F172A' }}
                resizeMode="contain"
              />
            )}
            <TouchableOpacity onPress={() => setPreviewPhoto(null)} style={[styles.cancelBtn, { marginTop: 12 }]}>
              <Text style={styles.cancelTxt}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  thumb: { width: 46, height: 46, borderRadius: 10, backgroundColor: '#E2E8F0' },
  mapBtn: {
    marginTop: 8,
    backgroundColor: '#EFF6FF',
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 10,
    alignItems: 'center',
  },
  mapBtnTxt: { fontSize: 12, fontWeight: '800', color: COLORS.primary },
  name: { fontSize: 15, fontWeight: '700', color: COLORS.text },
  sub: { fontSize: 11, color: COLORS.muted, marginTop: 2 },
  editBtn: { backgroundColor: '#F1F5F9', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 6 },
  editBtnTxt: { fontSize: 11, fontWeight: '700', color: COLORS.primary },
  input: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 10, padding: 10, marginTop: 6, fontSize: 13, backgroundColor: '#FFF' },
  label: { fontSize: 11, fontWeight: '700', color: COLORS.muted, marginTop: 8 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  chip: { paddingHorizontal: 9, paddingVertical: 5, borderRadius: 8, backgroundColor: '#F1F5F9' },
  chipActive: { backgroundColor: COLORS.primary },
  chipTxt: { fontSize: 11, fontWeight: '700', color: COLORS.text },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.55)', justifyContent: 'center', padding: 16 },
  modalCard: { backgroundColor: '#FFF', borderRadius: RADIUS.lg, padding: 16 },
  cancelBtn: { flex: 1, paddingVertical: 11, borderRadius: 10, backgroundColor: '#F1F5F9', alignItems: 'center' },
  cancelTxt: { fontWeight: '700', color: COLORS.text },
  saveBtn: { flex: 1, paddingVertical: 11, borderRadius: 10, backgroundColor: COLORS.primary, alignItems: 'center' },
  saveTxt: { fontWeight: '800', color: '#FFF' },
});
