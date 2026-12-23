import { StyleSheet } from 'react-native';

export const COLORS = {
  // Option 2: Nordic Spruce & Terracotta Clay on Warm Stone Linen
  bg: '#F8F7F4',
  bgElevated: '#FFFFFF',
  card: '#FFFFFF',
  cardMuted: '#F3F2EE',
  inputBg: '#F8F7F4',
  border: '#E4E1D8',
  borderStrong: '#D0CCC0',

  // Typography
  text: '#171A18',
  textSecondary: '#333834',
  muted: '#5E635D',
  mutedLight: '#8A9088',

  // Accents (Nordic Spruce + Terracotta Clay)
  primary: '#163A32',
  primaryDark: '#0D2620',
  primarySoft: '#E8F1EE',
  violet: '#C85A32',
  violetSoft: '#FDF0EB',
  sky: '#0F766E',
  skySoft: '#E6F4F1',
  emerald: '#15803D',
  emeraldSoft: '#E9F5EE',
  amber: '#B45309',
  amberSoft: '#FEF3C7',
  rose: '#B91C1C',
  roseSoft: '#FEE2E2',
  dark: '#171A18',
  darkCard: '#E8F1EE',
};

export const RADIUS = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  pill: 9999,
};

export const SHADOWS = {
  card: {
    shadowColor: '#171A18',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 2,
  },
  floating: {
    shadowColor: '#171A18',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.08,
    shadowRadius: 14,
    elevation: 4,
  },
};

export const commonStyles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  content: {
    padding: 14,
    paddingBottom: 28,
    gap: 12,
  },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 14,
    ...SHADOWS.card,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.text,
    letterSpacing: -0.2,
    marginBottom: 8,
  },
  label: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.muted,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: 4,
  },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.inputBg,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: COLORS.text,
  },
  primaryBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: RADIUS.md,
    paddingVertical: 12,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  outlineBtn: {
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.md,
    paddingVertical: 11,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  outlineBtnText: {
    color: COLORS.text,
    fontSize: 13,
    fontWeight: '600',
  },
  errorBanner: {
    backgroundColor: COLORS.roseSoft,
    borderColor: '#FECACA',
    borderWidth: 1,
    borderRadius: RADIUS.md,
    padding: 11,
  },
  errorText: {
    color: COLORS.rose,
    fontSize: 12,
    fontWeight: '600',
  },
  successBanner: {
    backgroundColor: COLORS.emeraldSoft,
    borderColor: '#BBF7D0',
    borderWidth: 1,
    borderRadius: RADIUS.md,
    padding: 11,
  },
  successText: {
    color: COLORS.emerald,
    fontSize: 12,
    fontWeight: '600',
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
