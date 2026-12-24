import { StyleSheet } from 'react-native';

export const COLORS = {
  // Option 2: Nordic Spruce & Terracotta Clay on Warm Stone Linen (Apple iOS Precision)
  bg: '#F7F6F2',
  bgElevated: '#FFFFFF',
  card: '#FFFFFF',
  cardMuted: '#F1EFE9',
  inputBg: '#F9F8F5',
  border: '#E6E3DA',
  borderStrong: '#D3CFC3',

  // Typography
  text: '#161917',
  textSecondary: '#343935',
  muted: '#646A63',
  mutedLight: '#929790',

  // Accents
  primary: '#163A32',
  primaryDark: '#0D2620',
  primarySoft: '#E7F0ED',
  violet: '#C85A32',
  violetSoft: '#FDF0EB',
  sky: '#0F766E',
  skySoft: '#E6F4F1',
  emerald: '#15803D',
  emeraldSoft: '#EAF6EE',
  amber: '#B45309',
  amberSoft: '#FEF4E2',
  rose: '#B91C1C',
  roseSoft: '#FEECEC',
  dark: '#161917',
  darkCard: '#E7F0ED',
};

export const FONT = {
  regular: { fontFamily: 'PlusJakartaSans_400Regular' } as const,
  medium: { fontFamily: 'PlusJakartaSans_500Medium' } as const,
  semibold: { fontFamily: 'PlusJakartaSans_600SemiBold' } as const,
  bold: { fontFamily: 'PlusJakartaSans_700Bold' } as const,
  extrabold: { fontFamily: 'PlusJakartaSans_800ExtraBold' } as const,
  tabular: { fontVariant: ['tabular-nums'] as ['tabular-nums'] } as const,
};

export const RADIUS = {
  xs: 7,
  sm: 10,
  md: 13,
  lg: 17,
  xl: 22,
  pill: 9999,
};

export const SHADOWS = {
  card: {
    shadowColor: '#161917',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.045,
    shadowRadius: 8,
    elevation: 2,
  },
  floating: {
    shadowColor: '#161917',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.09,
    shadowRadius: 18,
    elevation: 6,
  },
};

export const commonStyles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  content: {
    padding: 13,
    paddingBottom: 28,
    gap: 11,
  },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 13,
    ...SHADOWS.card,
  },
  cardTitle: {
    ...FONT.bold,
    fontSize: 13.5,
    color: COLORS.text,
    letterSpacing: -0.2,
    marginBottom: 8,
  },
  label: {
    ...FONT.bold,
    fontSize: 10,
    color: COLORS.muted,
    textTransform: 'uppercase',
    letterSpacing: 0.45,
    marginBottom: 4,
  },
  input: {
    ...FONT.medium,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.inputBg,
    paddingHorizontal: 11,
    paddingVertical: 9,
    fontSize: 13,
    color: COLORS.text,
  },
  primaryBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: RADIUS.md,
    paddingVertical: 11,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 6,
  },
  primaryBtnText: {
    ...FONT.bold,
    color: '#FFFFFF',
    fontSize: 13,
  },
  outlineBtn: {
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.md,
    paddingVertical: 10,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 6,
  },
  outlineBtnText: {
    ...FONT.semibold,
    color: COLORS.text,
    fontSize: 12,
  },
  errorBanner: {
    backgroundColor: COLORS.roseSoft,
    borderColor: '#FECACA',
    borderWidth: 1,
    borderRadius: RADIUS.md,
    padding: 10,
  },
  errorText: {
    ...FONT.semibold,
    color: COLORS.rose,
    fontSize: 11.5,
  },
  successBanner: {
    backgroundColor: COLORS.emeraldSoft,
    borderColor: '#BBF7D0',
    borderWidth: 1,
    borderRadius: RADIUS.md,
    padding: 10,
  },
  successText: {
    ...FONT.semibold,
    color: COLORS.emerald,
    fontSize: 11.5,
  },
});

export function formatInr(value: number | string | null | undefined): string {
  const num = Number(value ?? 0);
  return `₹${(Number.isFinite(num) ? num : 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}
