import React, { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  OFFLINE_MOBILE_TOKEN,
  isMobileNetworkError,
  mobileApiFetch,
  saveStoredSession,
} from '../lib/api';
import {
  saveOfflineAuthVerifier,
  verifyOfflineAuthVerifier,
} from '../lib/offline-db';
import { pullMastersToCache } from '../lib/sync-engine';
import { COLORS, RADIUS, SHADOWS, commonStyles } from '../lib/theme';
import type { MobileSessionUser } from '../lib/types';

export function LoginScreen({
  onLoggedIn,
}: {
  onLoggedIn: (user: MobileSessionUser) => void;
}) {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleLogin() {
    if (!identifier.trim() || !password) {
      setError('Enter your registered mobile number or email and password.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await mobileApiFetch<{
        accessToken: string;
        refreshToken: string;
        user: MobileSessionUser;
      }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          identifier: identifier.trim(),
          password,
          platform: 'ANDROID',
          deviceName: `D.G.Yard One Mobile (Android ${Platform.Version})`,
        }),
      });
      await saveStoredSession(data.accessToken, data.refreshToken, data.user);
      await saveOfflineAuthVerifier(identifier.trim(), password, data.user);
      try {
        await pullMastersToCache(false);
      } catch {
        // Offline or limited role continues smoothly
      }
      onLoggedIn(data.user);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      const canTryOffline =
        isMobileNetworkError(err) || /database.*unreachable|503/i.test(msg);
      if (canTryOffline) {
        const offlineUser = await verifyOfflineAuthVerifier(identifier.trim(), password);
        if (offlineUser) {
          await saveStoredSession(
            OFFLINE_MOBILE_TOKEN,
            OFFLINE_MOBILE_TOKEN,
            offlineUser,
          );
          onLoggedIn(offlineUser);
          return;
        }
        setError(
          'Offline mode: no cached login found on this device yet. Connect to internet once to sign in and download local data.',
        );
      } else {
        setError(msg || 'Unable to sign in. Please verify your credentials.');
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <KeyboardAvoidingView
      style={styles.wrap}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={styles.orbTop} />
      <View style={styles.orbBottom} />

      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <View style={styles.card}>
          <View style={styles.brandRow}>
            <View style={styles.logoBadge}>
              <Text style={styles.logoGlyph}>✦</Text>
            </View>
            <View>
              <View style={styles.titleLine}>
                <Text style={styles.brandName}>D.G.Yard</Text>
                <View style={styles.onePill}>
                  <Text style={styles.onePillText}>ONE</Text>
                </View>
              </View>
              <Text style={styles.tagline}>Intelligent Distribution Suite</Text>
            </View>
          </View>

          <Text style={styles.heading}>Sign in to your workspace</Text>
          <Text style={styles.subtitle}>
            Enter your registered mobile number or email to access billing, stock, orders, and field sync.
          </Text>

          {error ? (
            <View style={[commonStyles.errorBanner, { marginTop: 14 }]}>
              <Text style={commonStyles.errorText}>{error}</Text>
            </View>
          ) : null}

          <View style={styles.field}>
            <Text style={commonStyles.label}>Mobile Number or Email</Text>
            <TextInput
              value={identifier}
              onChangeText={setIdentifier}
              autoCapitalize="none"
              keyboardType="default"
              placeholder="e.g. 8298955009"
              placeholderTextColor={COLORS.mutedLight}
              style={commonStyles.input}
            />
          </View>

          <View style={styles.field}>
            <Text style={commonStyles.label}>Password</Text>
            <View style={styles.passwordWrap}>
              <TextInput
                value={password}
                onChangeText={setPassword}
                secureTextEntry={!showPassword}
                placeholder="••••••••••••"
                placeholderTextColor={COLORS.mutedLight}
                style={styles.passwordInput}
              />
              <TouchableOpacity
                onPress={() => setShowPassword((v) => !v)}
                style={styles.eyeBtn}
              >
                <Text style={styles.eyeText}>{showPassword ? 'Hide' : 'Show'}</Text>
              </TouchableOpacity>
            </View>
          </View>

          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => void handleLogin()}
            disabled={loading}
            style={[commonStyles.primaryBtn, styles.signBtn, { opacity: loading ? 0.7 : 1 }]}
          >
            {loading ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={commonStyles.primaryBtnText}>Sign In  →</Text>
            )}
          </TouchableOpacity>

          <View style={styles.footerInfo}>
            <Text style={styles.footerText}>
              Offline-ready SQLite local sync • Support: 8298955009
            </Text>
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: '#EEF2FF' },
  orbTop: {
    position: 'absolute',
    top: -90,
    left: -70,
    width: 260,
    height: 260,
    borderRadius: 130,
    backgroundColor: 'rgba(99, 102, 241, 0.22)',
  },
  orbBottom: {
    position: 'absolute',
    bottom: -100,
    right: -70,
    width: 280,
    height: 280,
    borderRadius: 140,
    backgroundColor: 'rgba(217, 70, 239, 0.16)',
  },
  scroll: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 20,
    paddingTop: Platform.OS === 'android' ? Math.max(StatusBar.currentHeight ?? 32, 28) + 12 : 20,
    paddingBottom: Platform.OS === 'android' ? 56 : 24,
  },
  card: {
    backgroundColor: 'rgba(255, 255, 255, 0.96)',
    borderRadius: 28,
    borderWidth: 1,
    borderColor: '#FFFFFF',
    padding: 24,
    ...SHADOWS.floating,
  },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 20 },
  logoBadge: {
    width: 48,
    height: 48,
    borderRadius: 16,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
    ...SHADOWS.card,
  },
  logoGlyph: { color: '#FFFFFF', fontSize: 22, fontWeight: '800' },
  titleLine: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  brandName: { fontSize: 20, fontWeight: '800', color: COLORS.text, letterSpacing: -0.4 },
  onePill: {
    backgroundColor: COLORS.violet,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  onePillText: { color: '#FFFFFF', fontSize: 9, fontWeight: '800', letterSpacing: 0.6 },
  tagline: { fontSize: 12, color: COLORS.muted, fontWeight: '500', marginTop: 1 },
  heading: { fontSize: 24, fontWeight: '800', color: COLORS.text, letterSpacing: -0.5 },
  subtitle: { fontSize: 13, color: COLORS.muted, marginTop: 4, lineHeight: 19 },
  field: { marginTop: 16 },
  passwordWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.inputBg,
    paddingRight: 10,
  },
  passwordInput: {
    flex: 1,
    paddingHorizontal: 13,
    paddingVertical: 10,
    fontSize: 14,
    color: COLORS.text,
  },
  eyeBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: COLORS.primarySoft,
  },
  eyeText: { fontSize: 11, fontWeight: '700', color: COLORS.primary },
  signBtn: { marginTop: 22, height: 48, borderRadius: 15 },
  footerInfo: {
    marginTop: 18,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    alignItems: 'center',
  },
  footerText: { fontSize: 11, color: COLORS.muted, textAlign: 'center' },
});
