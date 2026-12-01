import React from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { COLORS, RADIUS, SHADOWS } from '../lib/theme';
import { LottieLoader, PressableScale, SwipeDismissHandle } from './MotionMobile';

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
}: {
  options: Array<{ key: T; label: string }>;
  value: T;
  onChange: (next: T) => void;
}) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.segScroll}
      contentContainerStyle={styles.segWrap}
    >
      {options.map((opt) => {
        const active = opt.key === value;
        return (
          <TouchableOpacity
            key={opt.key}
            activeOpacity={0.8}
            onPress={() => onChange(opt.key)}
            style={[styles.segBtn, active && styles.segBtnActive]}
          >
            <Text style={[styles.segText, active && styles.segTextActive]}>{opt.label}</Text>
          </TouchableOpacity>
        );
      })}
    </ScrollView>
  );
}

export function IosSearchBar({
  value,
  onChangeText,
  placeholder = 'Search...',
}: {
  value: string;
  onChangeText: (v: string) => void;
  placeholder?: string;
}) {
  return (
    <View style={styles.searchWrap}>
      <Text style={styles.searchIcon}>🔍</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={COLORS.mutedLight}
        style={styles.searchInput}
      />
      {value.length > 0 && (
        <TouchableOpacity onPress={() => onChangeText('')} style={styles.clearBtn}>
          <Text style={styles.clearBtnText}>✕</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

export function StatusPill({
  label,
  tone = 'indigo',
}: {
  label: string;
  tone?: 'indigo' | 'emerald' | 'amber' | 'rose' | 'slate' | 'sky';
}) {
  const palette = {
    indigo: { bg: COLORS.primarySoft, fg: COLORS.primary },
    emerald: { bg: COLORS.emeraldSoft, fg: COLORS.emerald },
    amber: { bg: COLORS.amberSoft, fg: COLORS.amber },
    rose: { bg: COLORS.roseSoft, fg: COLORS.rose },
    sky: { bg: COLORS.skySoft, fg: COLORS.sky },
    slate: { bg: '#F1F5F9', fg: COLORS.textSecondary },
  }[tone];

  return (
    <View style={[styles.pill, { backgroundColor: palette.bg }]}>
      <Text style={[styles.pillText, { color: palette.fg }]}>{label}</Text>
    </View>
  );
}

export function KpiMetricCard({
  label,
  value,
  sub,
  tone = 'indigo',
  onPress,
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: 'indigo' | 'emerald' | 'amber' | 'rose' | 'sky' | 'violet';
  onPress?: () => void;
}) {
  const tonePalette = {
    indigo: { fg: COLORS.primary, bg: COLORS.primarySoft },
    emerald: { fg: COLORS.emerald, bg: COLORS.emeraldSoft },
    amber: { fg: COLORS.amber, bg: COLORS.amberSoft },
    rose: { fg: COLORS.rose, bg: COLORS.roseSoft },
    sky: { fg: COLORS.sky, bg: COLORS.skySoft },
    violet: { fg: COLORS.violet, bg: COLORS.violetSoft },
  }[tone];

  const cardInner = (
    <>
      <View style={[styles.kpiAccentBar, { backgroundColor: tonePalette.fg }]} />
      <View style={styles.kpiHeader}>
        <View style={[styles.kpiIconRing, { backgroundColor: tonePalette.bg }]}>
          <View style={[styles.kpiDot, { backgroundColor: tonePalette.fg }]} />
        </View>
        <Text numberOfLines={1} style={styles.kpiLabel}>
          {label}
        </Text>
      </View>
      <Text numberOfLines={1} adjustsFontSizeToFit style={styles.kpiValue}>
        {value}
      </Text>
      {sub ? (
        <Text numberOfLines={1} style={styles.kpiSub}>
          {sub}
        </Text>
      ) : null}
    </>
  );

  if (onPress) {
    return (
      <PressableScale onPress={onPress} style={styles.kpiCard}>
        {cardInner}
      </PressableScale>
    );
  }

  return <View style={styles.kpiCard}>{cardInner}</View>;
}

export function IosSheetModal({
  visible,
  title,
  subtitle,
  onClose,
  children,
}: {
  visible: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.sheetBackdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <SwipeDismissHandle onDismiss={onClose} style={styles.sheetCard}>
          <View style={styles.sheetHandle} />
          <View style={styles.sheetHeader}>
            <View style={{ flex: 1 }}>
              <Text style={styles.sheetTitle}>{title}</Text>
              {subtitle ? <Text style={styles.sheetSubtitle}>{subtitle}</Text> : null}
            </View>
            <TouchableOpacity onPress={onClose} style={styles.sheetCloseBtn}>
              <Text style={styles.sheetCloseText}>Done</Text>
            </TouchableOpacity>
          </View>
          <ScrollView
            style={styles.sheetBody}
            contentContainerStyle={{ paddingBottom: 28, gap: 12 }}
            keyboardShouldPersistTaps="handled"
          >
            {children}
          </ScrollView>
        </SwipeDismissHandle>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function SectionTitle({
  title,
  actionLabel,
  onAction,
}: {
  title: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <View style={styles.secRow}>
      <Text style={styles.secTitle}>{title}</Text>
      {actionLabel && onAction ? (
        <TouchableOpacity onPress={onAction}>
          <Text style={styles.secAction}>{actionLabel}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

export function LoadingCard({ label = 'Loading...' }: { label?: string }) {
  return (
    <View style={styles.loadingBox}>
      <LottieLoader size={42} />
      <Text style={styles.loadingText}>{label}</Text>
    </View>
  );
}

export function EmptyNotice({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <View style={styles.emptyBox}>
      <Text style={styles.emptyTitle}>{title}</Text>
      {subtitle ? <Text style={styles.emptySub}>{subtitle}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  segScroll: {
    flexGrow: 0,
  },
  segWrap: {
    flexDirection: 'row',
    backgroundColor: 'rgba(226, 232, 240, 0.72)',
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.9)',
    padding: 4,
    gap: 4,
  },
  segBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: RADIUS.md,
  },
  segBtnActive: {
    backgroundColor: '#FFFFFF',
    ...SHADOWS.card,
  },
  segText: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.muted,
  },
  segTextActive: {
    color: COLORS.primary,
    fontWeight: '800',
  },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.lg,
    paddingHorizontal: 13,
    height: 44,
    gap: 8,
    ...SHADOWS.card,
  },
  searchIcon: { fontSize: 13 },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: COLORS.text,
    paddingVertical: 0,
  },
  clearBtn: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#CBD5E1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  clearBtnText: { fontSize: 10, fontWeight: '800', color: '#FFFFFF' },
  pill: {
    alignSelf: 'flex-start',
    borderRadius: RADIUS.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  pillText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  kpiCard: {
    width: '48.2%',
    overflow: 'hidden',
    backgroundColor: 'rgba(255, 255, 255, 0.94)',
    borderRadius: RADIUS.lg,
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
    padding: 14,
    ...SHADOWS.card,
  },
  kpiAccentBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 3,
    opacity: 0.85,
  },
  kpiHeader: { flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 2 },
  kpiIconRing: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  kpiDot: { width: 8, height: 8, borderRadius: 4 },
  kpiLabel: { fontSize: 11, fontWeight: '700', color: COLORS.muted, flex: 1 },
  kpiValue: {
    marginTop: 8,
    fontSize: 18,
    fontWeight: '800',
    color: COLORS.text,
    letterSpacing: -0.4,
  },
  kpiSub: { marginTop: 3, fontSize: 10, color: COLORS.muted },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.42)',
    justifyContent: 'flex-end',
  },
  sheetCard: {
    maxHeight: '90%',
    backgroundColor: COLORS.bg,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingTop: 10,
    paddingBottom: Platform.OS === 'android' ? 44 : 16,
  },
  sheetHandle: {
    alignSelf: 'center',
    width: 42,
    height: 5,
    borderRadius: 3,
    backgroundColor: COLORS.borderStrong,
    marginBottom: 10,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    gap: 10,
  },
  sheetTitle: { fontSize: 17, fontWeight: '800', color: COLORS.text },
  sheetSubtitle: { fontSize: 12, color: COLORS.muted, marginTop: 2 },
  sheetCloseBtn: {
    backgroundColor: COLORS.primarySoft,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  sheetCloseText: { fontSize: 12, fontWeight: '700', color: COLORS.primary },
  sheetBody: { paddingHorizontal: 16, paddingTop: 14 },
  secRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  secTitle: { fontSize: 15, fontWeight: '800', color: COLORS.text, letterSpacing: -0.2 },
  secAction: { fontSize: 12, fontWeight: '700', color: COLORS.primary },
  loadingBox: {
    padding: 24,
    borderRadius: RADIUS.lg,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    gap: 8,
  },
  loadingText: { fontSize: 12, color: COLORS.muted, fontWeight: '600' },
  emptyBox: {
    padding: 24,
    borderRadius: RADIUS.lg,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    gap: 4,
  },
  emptyTitle: { fontSize: 14, fontWeight: '700', color: COLORS.text },
  emptySub: { fontSize: 12, color: COLORS.muted, textAlign: 'center' },
});
