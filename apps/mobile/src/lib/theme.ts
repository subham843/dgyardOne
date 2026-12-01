import { StyleSheet } from 'react-native';

export const COLORS = {
  // iOS System Grouped Surfaces
  bg: '#F2F2F7',
  bgElevated: '#FFFFFF',
  card: '#FFFFFF',
  cardMuted: '#F8FAFC',
  inputBg: '#F9FAFB',
  border: '#E5E5EA',
  borderStrong: '#D1D1D6',

  // Typography
  text: '#0F172A',
  textSecondary: '#334155',
  muted: '#64748B',
  mutedLight: '#94A3B8',

  // Apple-class Vibrant Accents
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
  darkCard: '#1E1B4B',
};

export const RADIUS = {
  sm: 10,
  md: 14,
  lg: 18,
  xl: 24,
  pill: 9999,
};

export const SHADOWS = {
  card: {
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 2,
  },
  floating: {
    shadowColor: '#312E81',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.14,
    shadowRadius: 20,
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
    paddingBottom: 104,
    gap: 14,
  },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 16,
    ...SHADOWS.card,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.text,
    letterSpacing: -0.2,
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
    borderColor: COLORS.borderStrong,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.inputBg,
    paddingHorizontal: 13,
    paddingVertical: 10,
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
    ...SHADOWS.card,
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
