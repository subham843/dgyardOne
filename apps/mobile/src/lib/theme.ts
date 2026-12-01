import { StyleSheet } from 'react-native';

export const COLORS = {
  // Bright Pearl-Aurora Light Surfaces (Zero Dark Cards)
  bg: '#F4F7FF',
  bgElevated: '#FFFFFF',
  card: 'rgba(255, 255, 255, 0.94)',
  cardMuted: '#F8FAFF',
  inputBg: '#F8FAFC',
  border: 'rgba(226, 232, 240, 0.9)',
  borderStrong: '#CBD5E1',

  // Typography
  text: '#0F172A',
  textSecondary: '#334155',
  muted: '#64748B',
  mutedLight: '#94A3B8',

  // Luminous Accents
  primary: '#4F46E5',
  primaryDark: '#3730A3',
  primarySoft: '#EEF2FF',
  violet: '#7C3AED',
  violetSoft: '#F5F3FF',
  sky: '#0284C7',
  skySoft: '#E0F2FE',
  emerald: '#059669',
  emeraldSoft: '#ECFDF5',
  amber: '#D97706',
  amberSoft: '#FFFBEB',
  rose: '#E11D48',
  roseSoft: '#FFF1F2',
  dark: '#0F172A',
  darkCard: '#EEF2FF',
};

export const RADIUS = {
  sm: 10,
  md: 14,
  lg: 20,
  xl: 26,
  pill: 9999,
};

export const SHADOWS = {
  card: {
    shadowColor: '#4F46E5',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.06,
    shadowRadius: 16,
    elevation: 3,
  },
  floating: {
    shadowColor: '#4F46E5',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.12,
    shadowRadius: 24,
    elevation: 8,
  },
};

export const commonStyles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  content: {
    padding: 16,
    paddingBottom: 32,
    gap: 14,
  },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: '#FFFFFF',
    padding: 16,
    ...SHADOWS.card,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.text,
    letterSpacing: -0.3,
    marginBottom: 10,
  },
  label: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.muted,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 5,
  },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.inputBg,
    paddingHorizontal: 13,
    paddingVertical: 11,
    fontSize: 14,
    color: COLORS.text,
  },
  primaryBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: RADIUS.md,
    paddingVertical: 13,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: COLORS.primary,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.24,
    shadowRadius: 12,
    elevation: 4,
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: 0.1,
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
    borderColor: '#FECDD3',
    borderWidth: 1,
    borderRadius: RADIUS.md,
    padding: 12,
  },
  errorText: {
    color: COLORS.rose,
    fontSize: 12,
    fontWeight: '600',
  },
  successBanner: {
    backgroundColor: COLORS.emeraldSoft,
    borderColor: '#A7F3D0',
    borderWidth: 1,
    borderRadius: RADIUS.md,
    padding: 12,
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
