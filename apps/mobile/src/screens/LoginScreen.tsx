import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  OFFLINE_MOBILE_TOKEN,
  getApiBaseUrl,
  isMobileNetworkError,
  mobileApiFetch,
  saveStoredSession,
  setApiBaseUrl,
} from '../lib/api';
import {
  saveOfflineAuthVerifier,
  verifyOfflineAuthVerifier,
} from '../lib/offline-db';
import { pullMastersToCache } from '../lib/sync-engine';
import { COLORS, commonStyles } from '../lib/theme';
import type { MobileSessionUser } from '../lib/types';

export function LoginScreen({
  onLoggedIn,
}: {
  onLoggedIn: (user: MobileSessionUser) => void;
}) {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [apiUrl, setApiUrl] = useState('');
  const [showServerConfig, setShowServerConfig] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void getApiBaseUrl().then(setApiUrl);
  }, []);

  async function handleLogin() {
    if (!identifier.trim() || !password) {
      setError('Enter registered mobile/email and password.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      if (apiUrl.trim()) {
        await setApiBaseUrl(apiUrl);
      }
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
          deviceName: `Android-${Platform.Version}`,
        }),
      });
      await saveStoredSession(data.accessToken, data.refreshToken, data.user);
      await saveOfflineAuthVerifier(identifier.trim(), password, data.user);
      try {
        await pullMastersToCache(false);
      } catch {
        // Offline or non-master role can still proceed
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
          'Offline and no saved credentials found on this phone. Connect to internet once to sign in.',
        );
      } else {
        setError(msg || 'Login failed. Check credentials or API URL.');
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
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <View style={styles.card}>
          <Text style={styles.brand}>D.G.Yard One • Intelligent Distribution</Text>
          <Text style={styles.title}>D.G.Yard One Field App</Text>
          <Text style={styles.subtitle}>
            Sign in with your ERP mobile number or email to sync dealers, orders, attendance, and collections.
          </Text>

          {error ? (
            <View style={[commonStyles.errorBanner, { marginTop: 12 }]}>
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
              placeholder="e.g. 9876543214 or 8298955009"
              style={commonStyles.input}
            />
          </View>

          <View style={styles.field}>
            <Text style={commonStyles.label}>Password</Text>
            <TextInput
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              placeholder="Enter password"
              style={commonStyles.input}
            />
          </View>

          <TouchableOpacity
            onPress={() => setShowServerConfig((v) => !v)}
            style={{ marginTop: 10 }}
          >
            <Text style={styles.link}>
              {showServerConfig ? 'Hide API Server Settings ▲' : 'Configure API Server URL ▼'}
            </Text>
          </TouchableOpacity>

          {showServerConfig ? (
            <View style={styles.serverBox}>
              <Text style={commonStyles.label}>Backend API Base URL</Text>
              <TextInput
                value={apiUrl}
                onChangeText={setApiUrl}
                autoCapitalize="none"
                placeholder="http://10.0.2.2:4000/api/v1"
                style={commonStyles.input}
              />
              <Text style={styles.hint}>
                Android Emulator: http://10.0.2.2:4000/api/v1 • Real Phone (same Wi-Fi): http://YOUR_PC_IP:4000/api/v1
              </Text>
            </View>
          ) : null}

          <TouchableOpacity
            onPress={() => void handleLogin()}
            disabled={loading}
            style={[commonStyles.primaryBtn, { marginTop: 18, opacity: loading ? 0.65 : 1 }]}
          >
            {loading ? (
              <ActivityIndicator color="#ffffff" />
            ) : (
              <Text style={commonStyles.primaryBtnText}>Sign In</Text>
            )}
          </TouchableOpacity>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: COLORS.bg },
  scroll: { flexGrow: 1, justifyContent: 'center', padding: 20 },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 20,
  },
  brand: { fontSize: 11, fontWeight: '700', color: COLORS.primary, letterSpacing: 0.4 },
  title: { marginTop: 6, fontSize: 21, fontWeight: '800', color: COLORS.text },
  subtitle: { marginTop: 6, fontSize: 13, color: COLORS.muted, lineHeight: 18 },
  field: { marginTop: 14 },
  link: { color: COLORS.primary, fontSize: 12, fontWeight: '600' },
  serverBox: {
    marginTop: 8,
    padding: 10,
    borderRadius: 8,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  hint: { marginTop: 6, fontSize: 11, color: COLORS.muted, lineHeight: 15 },
});
