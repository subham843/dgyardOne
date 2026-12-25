import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Keyboard,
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
import { Ionicons } from '@expo/vector-icons';
import { PressableScale } from '../components/MotionMobile';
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
import { COLORS, FONT, RADIUS, SHADOWS } from '../lib/theme';
import type { MobileSessionUser } from '../lib/types';

export function LoginScreen({
  onLoggedIn,
  onReplayIntro,
}: {
  onLoggedIn: (user: MobileSessionUser, isOffline?: boolean) => void;
  onReplayIntro?: () => void;
}) {
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const passwordInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const fullNameInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const regMobileInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const regEmailInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const regPassInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  const [keyboardHeight, setKeyboardHeight] = useState(0);

  useEffect(() => {
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const subShow = Keyboard.addListener(showEvt, (e) => {
      setKeyboardHeight(e.endCoordinates?.height ?? 280);
    });
    const subHide = Keyboard.addListener(hideEvt, () => {
      setKeyboardHeight(0);
    });
    return () => {
      subShow.remove();
      subHide.remove();
    };
  }, []);

  function scrollFormIntoView() {
    setTimeout(() => {
      scrollRef.current?.scrollToEnd({ animated: true });
    }, 150);
  }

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
  const submitLockRef = useRef(false);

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
    if (submitLockRef.current || loading) return;
    if (!identifier.trim() || !password) {
      setError('Enter mobile/email and password.');
      return;
    }
    submitLockRef.current = true;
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
      submitLockRef.current = false;
      setLoading(false);
    }
  }

  async function handleRegister() {
    if (submitLockRef.current || loading) return;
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

    submitLockRef.current = true;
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
      submitLockRef.current = false;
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
        ref={scrollRef}
        contentContainerStyle={[
          styles.scroll,
          keyboardHeight > 0 && {
            justifyContent: 'flex-start',
            paddingBottom: keyboardHeight + 48,
          },
        ]}
        keyboardShouldPersistTaps="handled"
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
          <View style={styles.badgePill}>
            <Ionicons name="shield-checkmark-outline" size={11} color={COLORS.primary} />
            <Text style={styles.brandSub}>Business Billing &amp; ERP</Text>
          </View>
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
              <Ionicons
                name="log-in-outline"
                size={13}
                color={mode === 'login' ? COLORS.primary : COLORS.muted}
              />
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
              <Ionicons
                name="person-add-outline"
                size={13}
                color={mode === 'register' ? COLORS.primary : COLORS.muted}
              />
              <Text style={[styles.modeTabTxt, mode === 'register' && styles.modeTabTxtActive]}>
                New User
              </Text>
            </TouchableOpacity>
          </View>

          {error ? (
            <View style={styles.errorBox}>
              <Ionicons name="alert-circle-outline" size={14} color={COLORS.rose} />
              <Text style={styles.errorTxt}>{error}</Text>
            </View>
          ) : null}

          {mode === 'login' ? (
            <>
              <View style={styles.inputBox}>
                <Ionicons name="person-outline" size={15} color={COLORS.mutedLight} />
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
                  placeholder="Mobile or Email"
                  placeholderTextColor={COLORS.mutedLight}
                  style={styles.textInput}
                />
              </View>

              <View style={[styles.inputBox, styles.passwordRow]}>
                <Ionicons name="lock-closed-outline" size={15} color={COLORS.mutedLight} />
                <TextInput
                  ref={passwordInputRef}
                  value={password}
                  onChangeText={setPassword}
                  onFocus={scrollFormIntoView}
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
                  <Ionicons
                    name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                    size={16}
                    color={COLORS.primary}
                  />
                </TouchableOpacity>
              </View>

              <PressableScale
                disabled={loading}
                onPress={() => void handleLogin()}
                style={[styles.ctaBtn, { opacity: loading ? 0.72 : 1 }]}
              >
                {loading ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <>
                    <Text style={styles.ctaTxt}>Sign In</Text>
                    <Ionicons name="arrow-forward" size={15} color="#FFFFFF" />
                  </>
                )}
              </PressableScale>
            </>
          ) : (
            <>
              <Text style={styles.trialNote}>7-day free business workspace setup.</Text>

              <View style={styles.inputBox}>
                <Ionicons name="storefront-outline" size={15} color={COLORS.mutedLight} />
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
                <Ionicons name="person-outline" size={15} color={COLORS.mutedLight} />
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
                <Ionicons name="call-outline" size={15} color={COLORS.mutedLight} />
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
                <Ionicons name="mail-outline" size={15} color={COLORS.mutedLight} />
                <TextInput
                  ref={regEmailInputRef}
                  value={regEmail}
                  onChangeText={setRegEmail}
                  onFocus={scrollFormIntoView}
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
                <Ionicons name="lock-closed-outline" size={15} color={COLORS.mutedLight} />
                <TextInput
                  ref={regPassInputRef}
                  value={regPassword}
                  onChangeText={setRegPassword}
                  onFocus={scrollFormIntoView}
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
                  <Ionicons
                    name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                    size={16}
                    color={COLORS.primary}
                  />
                </TouchableOpacity>
              </View>

              <PressableScale
                disabled={loading}
                onPress={() => void handleRegister()}
                style={[styles.ctaBtn, { opacity: loading ? 0.72 : 1 }]}
              >
                {loading ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <>
                    <Text style={styles.ctaTxt}>Create Workspace</Text>
                    <Ionicons name="arrow-forward" size={15} color="#FFFFFF" />
                  </>
                )}
              </PressableScale>
            </>
          )}
        </View>

        <View style={styles.footer}>
          <Ionicons name="lock-closed-outline" size={11} color={COLORS.emerald} />
          <Text style={styles.footerTxt}>Encrypted Workspace</Text>
          <Text style={styles.footerTxt}>•</Text>
          <TouchableOpacity onPress={() => void Linking.openURL(PRIVACY_POLICY_URL)}>
            <Text style={styles.privacyLink}>Privacy Policy</Text>
          </TouchableOpacity>
          {onReplayIntro ? (
            <>
              <Text style={styles.footerTxt}>•</Text>
              <TouchableOpacity onPress={onReplayIntro}>
                <Text style={styles.privacyLink}>App Tour</Text>
              </TouchableOpacity>
            </>
          ) : null}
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
    paddingHorizontal: 18,
    paddingTop: Platform.OS === 'android' ? Math.max(StatusBar.currentHeight ?? 32, 28) + 12 : 20,
    paddingBottom: Platform.OS === 'android' ? 40 : 24,
  },
  heroWrap: {
    alignItems: 'center',
    marginBottom: 18,
  },
  logoFrame: {
    width: 60,
    height: 60,
    borderRadius: 16,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 3,
    marginBottom: 9,
    ...SHADOWS.card,
  },
  logoImg: {
    width: '100%',
    height: '100%',
    borderRadius: 13,
  },
  brandTitle: {
    ...FONT.extrabold,
    fontSize: 20,
    color: COLORS.text,
    letterSpacing: -0.4,
  },
  badgePill: {
    marginTop: 5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.primarySoft,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 10,
    paddingVertical: 3.5,
  },
  brandSub: {
    ...FONT.bold,
    fontSize: 10,
    color: COLORS.primary,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 16,
    gap: 10,
    ...SHADOWS.floating,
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
    flexDirection: 'row',
    gap: 5,
    paddingVertical: 8,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeTabActive: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: COLORS.border,
    ...SHADOWS.card,
  },
  modeTabTxt: {
    ...FONT.semibold,
    fontSize: 11.5,
    color: COLORS.muted,
  },
  modeTabTxtActive: {
    ...FONT.bold,
    color: COLORS.primary,
  },
  trialNote: {
    ...FONT.medium,
    fontSize: 11,
    color: COLORS.muted,
    textAlign: 'center',
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.roseSoft,
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: RADIUS.md,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  errorTxt: {
    ...FONT.semibold,
    color: COLORS.rose,
    fontSize: 11.5,
  },
  inputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.inputBg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    paddingHorizontal: 12,
  },
  passwordRow: {
    paddingRight: 8,
  },
  textInput: {
    ...FONT.medium,
    flex: 1,
    paddingVertical: 11,
    fontSize: 13,
    color: COLORS.text,
  },
  eyeBtn: {
    padding: 6,
    borderRadius: 8,
    backgroundColor: COLORS.primarySoft,
  },
  ctaBtn: {
    marginTop: 4,
    height: 45,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.primary,
    flexDirection: 'row',
    gap: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctaTxt: {
    ...FONT.bold,
    color: '#FFFFFF',
    fontSize: 13.5,
  },
  footer: {
    marginTop: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  footerTxt: {
    ...FONT.medium,
    fontSize: 10.5,
    color: COLORS.muted,
  },
  privacyLink: {
    ...FONT.bold,
    fontSize: 10.5,
    color: COLORS.primary,
    textDecorationLine: 'underline',
  },
});
