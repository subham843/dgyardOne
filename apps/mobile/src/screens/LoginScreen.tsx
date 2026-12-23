import React, { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Linking,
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
import { PRIVACY_POLICY_URL } from '../lib/app-updater';
import {
  ensureMobileTenantScope,
  saveOfflineAuthVerifier,
  verifyOfflineAuthVerifier,
} from '../lib/offline-db';
import { pullMastersToCache } from '../lib/sync-engine';
import { COLORS, RADIUS } from '../lib/theme';
import type { MobileSessionUser } from '../lib/types';

export function LoginScreen({
  onLoggedIn,
}: {
  onLoggedIn: (user: MobileSessionUser, isOffline?: boolean) => void;
}) {
  const passwordInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const fullNameInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const regMobileInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const regEmailInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const regPassInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [companyName, setCompanyName] = useState('');
  const [fullName, setFullName] = useState('');
  const [regMobile, setRegMobile] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function completeCloudSignIn(loginId: string, loginSecret: string) {
    const data = await mobileApiFetch<{
      accessToken: string;
      refreshToken: string;
      user: MobileSessionUser;
    }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        identifier: loginId,
        password: loginSecret,
        platform: 'ANDROID',
        deviceName: `D.G.Yard One Mobile (Android ${Platform.Version})`,
      }),
    });
    await saveStoredSession(data.accessToken, data.refreshToken, data.user);
    await ensureMobileTenantScope(`${data.user.business.id}:${data.user.memberId}`);
    await saveOfflineAuthVerifier(loginId, loginSecret, data.user);
    try {
      await pullMastersToCache(false);
    } catch {
      // Offline or limited role continues cleanly
    }
    onLoggedIn(data.user, false);
  }

  async function handleLogin() {
    if (!identifier.trim() || !password) {
      setError('Enter mobile/email and password.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await completeCloudSignIn(identifier.trim(), password);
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
          onLoggedIn(offlineUser, true);
          return;
        }
        setError('Connect to internet once to enable offline login.');
      } else {
        setError(msg || 'Invalid mobile/email or password.');
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleRegister() {
    const cleanBiz = companyName.trim();
    const cleanName = fullName.trim();
    const cleanMobile = regMobile.trim();
    const cleanEmail = regEmail.trim().toLowerCase();

    if (cleanBiz.length < 2) {
      setError('Enter your Business / Shop name.');
      return;
    }
    if (cleanName.length < 2) {
      setError('Enter your full name.');
      return;
    }
    if (cleanMobile.length < 8) {
      setError('Enter a valid mobile number.');
      return;
    }
    if (!cleanEmail.includes('@')) {
      setError('Enter a valid email address.');
      return;
    }
    if (regPassword.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      await mobileApiFetch<{ trialStarted: boolean }>('/storefront/trial', {
        method: 'POST',
        body: JSON.stringify({
          companyName: cleanBiz,
          customerName: cleanName,
          customerMobile: cleanMobile,
          customerEmail: cleanEmail,
          password: regPassword,
          planTier: 'CLOUD',
        }),
      });
      await completeCloudSignIn(cleanMobile, regPassword);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      setError(msg || 'Unable to create workspace. Check internet and try again.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <KeyboardAvoidingView
      style={styles.canvas}
      enabled={Platform.OS === 'ios'}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <StatusBar barStyle="dark-content" />

      <ScrollView
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="always"
        removeClippedSubviews={false}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.heroWrap}>
          <View style={styles.logoFrame}>
            <Image
              source={require('../../assets/icon.png')}
              style={styles.logoImg}
              resizeMode="cover"
            />
          </View>
          <Text style={styles.brandTitle}>D.G.Yard One</Text>
          <Text style={styles.brandSub}>Billing, Inventory &amp; Team App</Text>
        </View>

        <View style={styles.card}>
          <View style={styles.modeSwitch}>
            <TouchableOpacity
              activeOpacity={0.8}
              disabled={loading}
              onPress={() => {
                setError(null);
                setMode('login');
              }}
              style={[styles.modeTab, mode === 'login' && styles.modeTabActive]}
            >
              <Text style={[styles.modeTabTxt, mode === 'login' && styles.modeTabTxtActive]}>
                Sign In
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              activeOpacity={0.8}
              disabled={loading}
              onPress={() => {
                setError(null);
                setMode('register');
              }}
              style={[styles.modeTab, mode === 'register' && styles.modeTabActive]}
            >
              <Text style={[styles.modeTabTxt, mode === 'register' && styles.modeTabTxtActive]}>
                New User? Register
              </Text>
            </TouchableOpacity>
          </View>

          {error ? (
            <View style={styles.errorBox}>
              <Text style={styles.errorTxt}>{error}</Text>
            </View>
          ) : null}

          {mode === 'login' ? (
            <>
              <View style={styles.inputBox}>
                <TextInput
                  value={identifier}
                  onChangeText={setIdentifier}
                  editable={!loading}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="default"
                  returnKeyType="next"
                  submitBehavior="submit"
                  onSubmitEditing={() => passwordInputRef.current?.focus()}
                  placeholder="Mobile Number or Email"
                  placeholderTextColor={COLORS.mutedLight}
                  style={styles.textInput}
                />
              </View>

              <View style={[styles.inputBox, styles.passwordRow]}>
                <TextInput
                  ref={passwordInputRef}
                  value={password}
                  onChangeText={setPassword}
                  editable={!loading}
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                  autoCorrect={false}
                  returnKeyType="done"
                  onSubmitEditing={() => void handleLogin()}
                  placeholder="Password"
                  placeholderTextColor={COLORS.mutedLight}
                  style={[styles.textInput, { flex: 1 }]}
                />
                <TouchableOpacity
                  activeOpacity={0.75}
                  onPress={() => setShowPassword((v) => !v)}
                  style={styles.eyeBtn}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Text style={styles.eyeTxt}>{showPassword ? 'Hide' : 'Show'}</Text>
                </TouchableOpacity>
              </View>

              <TouchableOpacity
                activeOpacity={0.85}
                disabled={loading}
                onPress={() => void handleLogin()}
                style={[styles.ctaBtn, { opacity: loading ? 0.72 : 1 }]}
              >
                {loading ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.ctaTxt}>Sign In</Text>
                )}
              </TouchableOpacity>
            </>
          ) : (
            <>
              <Text style={styles.trialNote}>
                Start 7-day free business workspace.
              </Text>

              <View style={styles.inputBox}>
                <TextInput
                  value={companyName}
                  onChangeText={setCompanyName}
                  editable={!loading}
                  returnKeyType="next"
                  submitBehavior="submit"
                  onSubmitEditing={() => fullNameInputRef.current?.focus()}
                  placeholder="Business / Shop Name"
                  placeholderTextColor={COLORS.mutedLight}
                  style={styles.textInput}
                />
              </View>

              <View style={styles.inputBox}>
                <TextInput
                  ref={fullNameInputRef}
                  value={fullName}
                  onChangeText={setFullName}
                  editable={!loading}
                  returnKeyType="next"
                  submitBehavior="submit"
                  onSubmitEditing={() => regMobileInputRef.current?.focus()}
                  placeholder="Your Name"
                  placeholderTextColor={COLORS.mutedLight}
                  style={styles.textInput}
                />
              </View>

              <View style={styles.inputBox}>
                <TextInput
                  ref={regMobileInputRef}
                  value={regMobile}
                  onChangeText={setRegMobile}
                  editable={!loading}
                  keyboardType="phone-pad"
                  returnKeyType="next"
                  submitBehavior="submit"
                  onSubmitEditing={() => regEmailInputRef.current?.focus()}
                  placeholder="Mobile Number"
                  placeholderTextColor={COLORS.mutedLight}
                  style={styles.textInput}
                />
              </View>

              <View style={styles.inputBox}>
                <TextInput
                  ref={regEmailInputRef}
                  value={regEmail}
                  onChangeText={setRegEmail}
                  editable={!loading}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="email-address"
                  returnKeyType="next"
                  submitBehavior="submit"
                  onSubmitEditing={() => regPassInputRef.current?.focus()}
                  placeholder="Email Address"
                  placeholderTextColor={COLORS.mutedLight}
                  style={styles.textInput}
                />
              </View>

              <View style={[styles.inputBox, styles.passwordRow]}>
                <TextInput
                  ref={regPassInputRef}
                  value={regPassword}
                  onChangeText={setRegPassword}
                  editable={!loading}
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                  autoCorrect={false}
                  returnKeyType="done"
                  onSubmitEditing={() => void handleRegister()}
                  placeholder="Password (min 6 chars)"
                  placeholderTextColor={COLORS.mutedLight}
                  style={[styles.textInput, { flex: 1 }]}
                />
                <TouchableOpacity
                  activeOpacity={0.75}
                  onPress={() => setShowPassword((v) => !v)}
                  style={styles.eyeBtn}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Text style={styles.eyeTxt}>{showPassword ? 'Hide' : 'Show'}</Text>
                </TouchableOpacity>
              </View>

              <TouchableOpacity
                activeOpacity={0.85}
                disabled={loading}
                onPress={() => void handleRegister()}
                style={[styles.ctaBtn, { opacity: loading ? 0.72 : 1 }]}
              >
                {loading ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.ctaTxt}>Create Workspace</Text>
                )}
              </TouchableOpacity>
            </>
          )}
        </View>

        <View style={styles.footer}>
          <Text style={styles.footerTxt}>Secure Cloud Workspace</Text>
          <Text style={styles.footerTxt}>•</Text>
          <TouchableOpacity onPress={() => void Linking.openURL(PRIVACY_POLICY_URL)}>
            <Text style={styles.privacyLink}>Privacy Policy</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  canvas: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  scroll: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingTop: Platform.OS === 'android' ? Math.max(StatusBar.currentHeight ?? 32, 28) + 12 : 20,
    paddingBottom: Platform.OS === 'android' ? 40 : 24,
  },
  heroWrap: {
    alignItems: 'center',
    marginBottom: 20,
  },
  logoFrame: {
    width: 68,
    height: 68,
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 3,
    marginBottom: 10,
  },
  logoImg: {
    width: '100%',
    height: '100%',
    borderRadius: 14,
  },
  brandTitle: {
    fontSize: 23,
    fontWeight: '800',
    color: COLORS.text,
    letterSpacing: -0.4,
  },
  brandSub: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.muted,
    marginTop: 2,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 18,
    gap: 12,
  },
  modeSwitch: {
    flexDirection: 'row',
    backgroundColor: COLORS.cardMuted,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 3,
    gap: 3,
  },
  modeTab: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 9,
    alignItems: 'center',
  },
  modeTabActive: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  modeTabTxt: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.muted,
  },
  modeTabTxtActive: {
    color: COLORS.primary,
    fontWeight: '800',
  },
  trialNote: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.muted,
    textAlign: 'center',
  },
  errorBox: {
    backgroundColor: COLORS.roseSoft,
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: RADIUS.md,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  errorTxt: {
    color: COLORS.rose,
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
  inputBox: {
    backgroundColor: COLORS.inputBg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
  },
  passwordRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: 8,
  },
  textInput: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
    fontWeight: '500',
    color: COLORS.text,
  },
  eyeBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: COLORS.primarySoft,
  },
  eyeTxt: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.primary,
  },
  ctaBtn: {
    marginTop: 4,
    height: 48,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctaTxt: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  footer: {
    marginTop: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  footerTxt: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.muted,
  },
  privacyLink: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.primary,
    textDecorationLine: 'underline',
  },
});
