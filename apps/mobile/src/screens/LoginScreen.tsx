import React, { useEffect, useRef, useState } from 'react';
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
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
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
import type { MobileSessionUser } from '../lib/types';

export function LoginScreen({
  onLoggedIn,
}: {
  onLoggedIn: (user: MobileSessionUser, isOffline?: boolean) => void;
}) {
  const reduced = useReducedMotion();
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

  const orb1Y = useSharedValue(0);
  const orb2X = useSharedValue(0);
  const haloScale = useSharedValue(1);

  useEffect(() => {
    if (reduced) return;
    orb1Y.value = withRepeat(
      withSequence(
        withTiming(18, { duration: 4200, easing: Easing.inOut(Easing.sin) }),
        withTiming(-14, { duration: 4200, easing: Easing.inOut(Easing.sin) }),
      ),
      -1,
      true,
    );
    orb2X.value = withRepeat(
      withSequence(
        withTiming(-20, { duration: 5000, easing: Easing.inOut(Easing.sin) }),
        withTiming(16, { duration: 5000, easing: Easing.inOut(Easing.sin) }),
      ),
      -1,
      true,
    );
    haloScale.value = withRepeat(
      withSequence(
        withTiming(1.07, { duration: 2800, easing: Easing.inOut(Easing.sin) }),
        withTiming(0.97, { duration: 2800, easing: Easing.inOut(Easing.sin) }),
      ),
      -1,
      true,
    );
  }, [reduced, orb1Y, orb2X, haloScale]);

  const orb1Style = useAnimatedStyle(() => ({
    transform: [{ translateY: orb1Y.value }],
  }));
  const orb2Style = useAnimatedStyle(() => ({
    transform: [{ translateX: orb2X.value }, { translateY: -orb1Y.value * 0.6 }],
  }));
  const haloStyle = useAnimatedStyle(() => ({
    transform: [{ scale: haloScale.value }],
  }));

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
      // Offline or limited role continues smoothly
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
        setError('Offline login not cached yet. Connect once to sign in.');
      } else {
        setError(msg || 'Invalid credentials.');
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
      setError(msg || 'Unable to create workspace right now. Please check internet connection.');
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

      {/* Layered bright pastel aurora glow orbs */}
      <Animated.View style={[styles.orbIndigo, orb1Style]} pointerEvents="none" />
      <Animated.View style={[styles.orbMagenta, orb2Style]} pointerEvents="none" />
      <View style={styles.orbCyan} pointerEvents="none" />
      <View style={styles.orbPeach} pointerEvents="none" />

      <ScrollView
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="always"
        removeClippedSubviews={false}
        showsVerticalScrollIndicator={false}
      >
        {/* Minimal Floating Light Brand Identity */}
        <Animated.View
          entering={reduced ? undefined : FadeInDown.duration(440).springify().damping(16)}
          style={styles.heroWrap}
        >
          <View style={styles.logoOuter}>
            <Animated.View style={[styles.logoGlowRing, haloStyle]} />
            <View style={styles.logoGlassFrame}>
              <Image
                source={require('../../assets/icon.png')}
                style={styles.logoImg}
                resizeMode="cover"
              />
            </View>
          </View>
          <Text style={styles.brandTitle}>D.G.Yard One</Text>
          <View style={styles.powerPill}>
            <Text style={styles.powerTxt}>Universal Business ERP</Text>
          </View>
        </Animated.View>

        {/* Bright Frosted Glassmorphic Auth Card (static View around TextInputs prevents Android focus-drop) */}
        <View style={styles.glassCard}>
          <View style={styles.glassSpecularTop} pointerEvents="none" />

          <View style={styles.modeSwitch}>
            <TouchableOpacity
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
            <Animated.View
              entering={reduced ? undefined : FadeIn.duration(200)}
              style={styles.errorPill}
            >
              <Text style={styles.errorTxt}>{error}</Text>
            </Animated.View>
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
                  placeholder="Mobile or Email"
                  placeholderTextColor="#94A3B8"
                  style={styles.glassInput}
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
                  placeholderTextColor="#94A3B8"
                  style={[styles.glassInput, { flex: 1 }]}
                />
                <TouchableOpacity
                  onPress={() => setShowPassword((v) => !v)}
                  style={styles.eyeGlassBtn}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Text style={styles.eyeTxt}>{showPassword ? 'Hide' : 'Show'}</Text>
                </TouchableOpacity>
              </View>

              <PressableScale
                disabled={loading}
                onPress={() => void handleLogin()}
                style={[styles.ctaBtn, { opacity: loading ? 0.72 : 1 }]}
              >
                <View style={styles.ctaSpecular} pointerEvents="none" />
                {loading ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.ctaTxt}>Sign In  →</Text>
                )}
              </PressableScale>
            </>
          ) : (
            <>
              <Text style={styles.trialNote}>
                Start your 7-day free business workspace — no payment required.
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
                  placeholderTextColor="#94A3B8"
                  style={styles.glassInput}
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
                  placeholder="Your Full Name"
                  placeholderTextColor="#94A3B8"
                  style={styles.glassInput}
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
                  placeholderTextColor="#94A3B8"
                  style={styles.glassInput}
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
                  placeholderTextColor="#94A3B8"
                  style={styles.glassInput}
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
                  placeholder="Create Password (min 6 chars)"
                  placeholderTextColor="#94A3B8"
                  style={[styles.glassInput, { flex: 1 }]}
                />
                <TouchableOpacity
                  onPress={() => setShowPassword((v) => !v)}
                  style={styles.eyeGlassBtn}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Text style={styles.eyeTxt}>{showPassword ? 'Hide' : 'Show'}</Text>
                </TouchableOpacity>
              </View>

              <PressableScale
                disabled={loading}
                onPress={() => void handleRegister()}
                style={[styles.ctaBtn, { opacity: loading ? 0.72 : 1 }]}
              >
                <View style={styles.ctaSpecular} pointerEvents="none" />
                {loading ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.ctaTxt}>Create Free Workspace  →</Text>
                )}
              </PressableScale>
            </>
          )}
        </View>

        <View style={styles.quietFooter}>
          <View style={styles.quietDot} />
          <Text style={styles.quietTxt}>Secure Cloud Workspace</Text>
          <Text style={styles.quietTxt}>•</Text>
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
    backgroundColor: '#F4F7FF',
  },
  orbIndigo: {
    position: 'absolute',
    top: -110,
    left: -85,
    width: 320,
    height: 320,
    borderRadius: 160,
    backgroundColor: 'rgba(129, 140, 248, 0.24)',
  },
  orbMagenta: {
    position: 'absolute',
    top: '32%',
    right: -95,
    width: 280,
    height: 280,
    borderRadius: 140,
    backgroundColor: 'rgba(244, 114, 182, 0.20)',
  },
  orbCyan: {
    position: 'absolute',
    bottom: -100,
    left: -55,
    width: 270,
    height: 270,
    borderRadius: 135,
    backgroundColor: 'rgba(56, 189, 248, 0.20)',
  },
  orbPeach: {
    position: 'absolute',
    bottom: 80,
    right: 20,
    width: 170,
    height: 170,
    borderRadius: 85,
    backgroundColor: 'rgba(192, 132, 252, 0.16)',
  },
  scroll: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 22,
    paddingTop: Platform.OS === 'android' ? Math.max(StatusBar.currentHeight ?? 32, 28) + 18 : 24,
    paddingBottom: Platform.OS === 'android' ? 48 : 28,
  },
  heroWrap: {
    alignItems: 'center',
    marginBottom: 26,
  },
  logoOuter: {
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  logoGlowRing: {
    position: 'absolute',
    width: 102,
    height: 102,
    borderRadius: 32,
    backgroundColor: 'rgba(99, 102, 241, 0.14)',
    borderWidth: 1.5,
    borderColor: 'rgba(129, 140, 248, 0.35)',
  },
  logoGlassFrame: {
    width: 82,
    height: 82,
    borderRadius: 24,
    padding: 4,
    backgroundColor: 'rgba(255, 255, 255, 0.88)',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
    shadowColor: '#4F46E5',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.16,
    shadowRadius: 18,
    elevation: 6,
  },
  logoImg: {
    width: '100%',
    height: '100%',
    borderRadius: 19,
  },
  brandTitle: {
    fontSize: 27,
    fontWeight: '800',
    color: '#0F172A',
    letterSpacing: -0.6,
  },
  powerPill: {
    marginTop: 7,
    paddingHorizontal: 13,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.85)',
    borderWidth: 1,
    borderColor: 'rgba(99, 102, 241, 0.2)',
    shadowColor: '#6366F1',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.08,
    shadowRadius: 6,
    elevation: 2,
  },
  powerTxt: {
    fontSize: 11,
    fontWeight: '700',
    color: '#4F46E5',
    letterSpacing: 0.4,
  },
  glassCard: {
    overflow: 'hidden',
    backgroundColor: 'rgba(255, 255, 255, 0.82)',
    borderRadius: 28,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.96)',
    padding: 22,
    gap: 14,
    shadowColor: '#4F46E5',
    shadowOffset: { width: 0, height: 18 },
    shadowOpacity: 0.14,
    shadowRadius: 28,
    elevation: 10,
  },
  glassSpecularTop: {
    position: 'absolute',
    top: 0,
    left: 24,
    right: 24,
    height: 2,
    backgroundColor: '#FFFFFF',
  },
  errorPill: {
    backgroundColor: '#FFF1F2',
    borderWidth: 1,
    borderColor: '#FECDD3',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  errorTxt: {
    color: '#BE123C',
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
  inputBox: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1.2,
    borderColor: '#CBD5E1',
    borderRadius: 16,
  },
  passwordRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: 10,
  },
  glassInput: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 15,
    fontWeight: '500',
    color: '#0F172A',
  },
  eyeGlassBtn: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: '#EEF2FF',
  },
  eyeTxt: {
    fontSize: 11,
    fontWeight: '700',
    color: '#4F46E5',
  },
  ctaBtn: {
    marginTop: 6,
    height: 52,
    borderRadius: 17,
    overflow: 'hidden',
    backgroundColor: '#4F46E5',
    borderWidth: 1,
    borderColor: 'rgba(129, 140, 248, 0.65)',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#4F46E5',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.3,
    shadowRadius: 16,
    elevation: 8,
  },
  ctaSpecular: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 22,
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
  },
  ctaTxt: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  quietFooter: {
    marginTop: 22,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  quietDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: '#10B981',
  },
  quietTxt: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748B',
    letterSpacing: 0.3,
  },
  privacyLink: {
    fontSize: 11,
    fontWeight: '700',
    color: '#4F46E5',
    textDecorationLine: 'underline',
  },
  modeSwitch: {
    flexDirection: 'row',
    backgroundColor: '#EEF2FF',
    borderRadius: 14,
    padding: 4,
    gap: 4,
  },
  modeTab: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 11,
    alignItems: 'center',
  },
  modeTabActive: {
    backgroundColor: '#FFFFFF',
    shadowColor: '#4F46E5',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 6,
    elevation: 2,
  },
  modeTabTxt: {
    fontSize: 12,
    fontWeight: '700',
    color: '#64748B',
  },
  modeTabTxtActive: {
    color: '#4F46E5',
  },
  trialNote: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#475569',
    textAlign: 'center',
    lineHeight: 16,
  },
});
