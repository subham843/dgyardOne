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
import { Ionicons } from '@expo/vector-icons';
import { COLORS, FONT, RADIUS, SHADOWS } from '../lib/theme';
import { LottieLoader, PressableScale, SwipeDismissHandle } from './MotionMobile';

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
}: {
  options: Array<{ key: T; label: string; icon?: React.ComponentProps<typeof Ionicons>['name'] }>;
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
            {opt.icon ? (
              <Ionicons
                name={opt.icon}
                size={12}
                color={active ? COLORS.primary : COLORS.muted}
              />
            ) : null}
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
      <Ionicons name="search-outline" size={15} color={COLORS.mutedLight} />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={COLORS.mutedLight}
        style={styles.searchInput}
      />
      {value.length > 0 && (
        <TouchableOpacity onPress={() => onChangeText('')} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Ionicons name="close-circle" size={17} color={COLORS.mutedLight} />
        </TouchableOpacity>
      )}
    </View>
  );
}

export function StatusPill({
  label,
  tone = 'indigo',
  icon,
}: {
  label: string;
  tone?: 'indigo' | 'emerald' | 'amber' | 'rose' | 'slate' | 'sky';
  icon?: React.ComponentProps<typeof Ionicons>['name'];
}) {
  const palette = {
    indigo: { bg: COLORS.primarySoft, fg: COLORS.primary },
    emerald: { bg: COLORS.emeraldSoft, fg: COLORS.emerald },
    amber: { bg: COLORS.amberSoft, fg: COLORS.amber },
    rose: { bg: COLORS.roseSoft, fg: COLORS.rose },
    sky: { bg: COLORS.skySoft, fg: COLORS.sky },
    slate: { bg: COLORS.cardMuted, fg: COLORS.textSecondary },
  }[tone];

  return (
    <View style={[styles.pill, { backgroundColor: palette.bg }]}>
      {icon ? <Ionicons name={icon} size={11} color={palette.fg} /> : null}
      <Text style={[styles.pillText, { color: palette.fg }]}>{label}</Text>
    </View>
  );
}

export function KpiMetricCard({
  label,
  value,
  sub,
  tone = 'indigo',
  icon,
  onPress,
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: 'indigo' | 'emerald' | 'amber' | 'rose' | 'sky' | 'violet';
  icon?: React.ComponentProps<typeof Ionicons>['name'];
  onPress?: () => void;
}) {
  const tonePalette = {
    indigo: { fg: COLORS.primary, bg: COLORS.primarySoft, defIcon: 'receipt-outline' as const },
    emerald: { fg: COLORS.emerald, bg: COLORS.emeraldSoft, defIcon: 'wallet-outline' as const },
    amber: { fg: COLORS.amber, bg: COLORS.amberSoft, defIcon: 'time-outline' as const },
    rose: { fg: COLORS.rose, bg: COLORS.roseSoft, defIcon: 'cart-outline' as const },
    sky: { fg: COLORS.sky, bg: COLORS.skySoft, defIcon: 'bag-handle-outline' as const },
    violet: { fg: COLORS.violet, bg: COLORS.violetSoft, defIcon: 'cube-outline' as const },
  }[tone];

  const cardInner = (
    <>
      <View style={styles.kpiHeader}>
        <View style={[styles.kpiIconBox, { backgroundColor: tonePalette.bg }]}>
          <Ionicons name={icon ?? tonePalette.defIcon} size={13} color={tonePalette.fg} />
        </View>
        <Text numberOfLines={1} style={styles.kpiLabel}>
          {label}
        </Text>
        {onPress ? <Ionicons name="chevron-forward" size={12} color={COLORS.mutedLight} /> : null}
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
    <Modal visible={visible} animationType="fade" transparent onRequestClose={onClose}>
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
            contentContainerStyle={{ paddingBottom: 28, gap: 10 }}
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
        <TouchableOpacity onPress={onAction} style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
          <Text style={styles.secAction}>{actionLabel}</Text>
          <Ionicons name="chevron-forward" size={12} color={COLORS.primary} />
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

export function LoadingCard({ label = 'Loading...' }: { label?: string }) {
  return (
    <View style={styles.loadingBox}>
      <LottieLoader size={28} />
      <Text style={styles.loadingText}>{label}</Text>
    </View>
  );
}

export function EmptyNotice({
  title,
  subtitle,
  icon = 'document-text-outline',
}: {
  title: string;
  subtitle?: string;
  icon?: React.ComponentProps<typeof Ionicons>['name'];
}) {
  return (
    <View style={styles.emptyBox}>
      <Ionicons name={icon} size={24} color={COLORS.mutedLight} />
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
    backgroundColor: COLORS.cardMuted,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 3,
    gap: 3,
  },
  segBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: RADIUS.sm,
  },
  segBtnActive: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: COLORS.border,
    ...SHADOWS.card,
  },
  segText: {
    ...FONT.semibold,
    fontSize: 11,
    color: COLORS.muted,
  },
  segTextActive: {
    ...FONT.bold,
    color: COLORS.primary,
  },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    paddingHorizontal: 11,
    height: 39,
    gap: 7,
  },
  searchInput: {
    ...FONT.medium,
    flex: 1,
    fontSize: 12.5,
    color: COLORS.text,
    paddingVertical: 0,
  },
  pill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 9,
    paddingVertical: 3.5,
  },
  pillText: {
    ...FONT.bold,
    fontSize: 9.5,
    letterSpacing: 0.25,
  },
  kpiCard: {
    width: '48.4%',
    backgroundColor: '#FFFFFF',
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 12,
    ...SHADOWS.card,
  },
  kpiHeader: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  kpiIconBox: {
    width: 24,
    height: 24,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  kpiLabel: {
    ...FONT.semibold,
    fontSize: 10.5,
    color: COLORS.muted,
    flex: 1,
  },
  kpiValue: {
    ...FONT.extrabold,
    ...FONT.tabular,
    marginTop: 7,
    fontSize: 15.5,
    color: COLORS.text,
    letterSpacing: -0.3,
  },
  kpiSub: {
    ...FONT.medium,
    marginTop: 2,
    fontSize: 9.5,
    color: COLORS.muted,
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(22, 25, 23, 0.42)',
    justifyContent: 'flex-end',
  },
  sheetCard: {
    maxHeight: '90%',
    backgroundColor: COLORS.bg,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: 10,
    paddingBottom: Platform.OS === 'android' ? 44 : 16,
  },
  sheetHandle: {
    alignSelf: 'center',
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: COLORS.borderStrong,
    marginBottom: 8,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    gap: 10,
  },
  sheetTitle: { ...FONT.bold, fontSize: 15, color: COLORS.text },
  sheetSubtitle: { ...FONT.medium, fontSize: 11, color: COLORS.muted, marginTop: 1 },
  sheetCloseBtn: {
    backgroundColor: COLORS.primarySoft,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  sheetCloseText: { ...FONT.bold, fontSize: 11, color: COLORS.primary },
  sheetBody: { paddingHorizontal: 14, paddingTop: 12 },
  secRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  secTitle: {
    ...FONT.bold,
    fontSize: 12,
    color: COLORS.muted,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  secAction: { ...FONT.bold, fontSize: 11, color: COLORS.primary },
  loadingBox: {
    padding: 20,
    borderRadius: RADIUS.lg,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    gap: 8,
  },
  loadingText: { ...FONT.medium, fontSize: 11, color: COLORS.muted },
  emptyBox: {
    padding: 22,
    borderRadius: RADIUS.lg,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    gap: 5,
  },
  emptyTitle: { ...FONT.bold, fontSize: 12.5, color: COLORS.text },
  emptySub: { ...FONT.regular, fontSize: 11, color: COLORS.muted, textAlign: 'center' },
});
