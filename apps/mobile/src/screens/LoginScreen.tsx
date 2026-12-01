import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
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
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  FadeInUp,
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
import {
  saveOfflineAuthVerifier,
  verifyOfflineAuthVerifier,
} from '../lib/offline-db';
import { pullMastersToCache } from '../lib/sync-engine';
import type { MobileSessionUser } from '../lib/types';

export function LoginScreen({
  onLoggedIn,
}: {
  onLoggedIn: (user: MobileSessionUser) => void;
}) {
  const reduced = useReducedMotion();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [focusedField, setFocusedField] = useState<'id' | 'pw' | null>(null);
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

  async function handleLogin() {
    if (!identifier.trim() || !password) {
      setError('Enter mobile/email and password.');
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
          deviceName: `CosmoTrack ERP Mobile (Android ${Platform.Version})`,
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
        setError('Offline login not cached yet. Connect once to sign in.');
      } else {
        setError(msg || 'Invalid credentials.');
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <KeyboardAvoidingView
      style={styles.canvas}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <StatusBar barStyle="light-content" />

      {/* Layered animated aurora glow orbs */}
      <Animated.View style={[styles.orbIndigo, orb1Style]} pointerEvents="none" />
      <Animated.View style={[styles.orbMagenta, orb2Style]} pointerEvents="none" />
      <View style={styles.orbCyan} pointerEvents="none" />

      <ScrollView
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* Minimal Floating Brand Identity */}
        <Animated.View
          entering={reduced ? undefined : FadeInDown.duration(420)}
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
          <Text style={styles.brandTitle}>CosmoTrack ERP</Text>
          <View style={styles.powerPill}>
            <Text style={styles.powerTxt}>Power By D.G.Yard</Text>
          </View>
        </Animated.View>

        {/* Translucent Glassmorphic Auth Card */}
        <Animated.View
          entering={reduced ? undefined : FadeInUp.delay(90).duration(440)}
          style={styles.glassCard}
        >
          <View style={styles.glassSpecularTop} pointerEvents="none" />

          {error ? (
            <Animated.View
              entering={reduced ? undefined : FadeIn.duration(200)}
              style={styles.errorPill}
            >
              <Text style={styles.errorTxt}>{error}</Text>
            </Animated.View>
          ) : null}

          <View
            style={[
              styles.inputBox,
              focusedField === 'id' && styles.inputBoxFocused,
            ]}
          >
            <TextInput
              value={identifier}
              onChangeText={setIdentifier}
              onFocus={() => setFocusedField('id')}
              onBlur={() => setFocusedField((f) => (f === 'id' ? null : f))}
              autoCapitalize="none"
              keyboardType="default"
              returnKeyType="next"
              placeholder="Mobile or Email"
              placeholderTextColor="rgba(203, 213, 225, 0.55)"
              style={styles.glassInput}
            />
          </View>

          <View
            style={[
              styles.inputBox,
              styles.passwordRow,
              focusedField === 'pw' && styles.inputBoxFocused,
            ]}
          >
            <TextInput
              value={password}
              onChangeText={setPassword}
              onFocus={() => setFocusedField('pw')}
              onBlur={() => setFocusedField((f) => (f === 'pw' ? null : f))}
              secureTextEntry={!showPassword}
              returnKeyType="done"
              onSubmitEditing={() => void handleLogin()}
              placeholder="Password"
              placeholderTextColor="rgba(203, 213, 225, 0.55)"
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
        </Animated.View>

        <View style={styles.quietFooter}>
          <View style={styles.quietDot} />
          <Text style={styles.quietTxt}>Secure Cloud Workspace</Text>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  canvas: {
    flex: 1,
    backgroundColor: '#060A1F',
  },
  orbIndigo: {
    position: 'absolute',
    top: -110,
    left: -80,
    width: 310,
    height: 310,
    borderRadius: 155,
    backgroundColor: 'rgba(99, 102, 241, 0.34)',
  },
  orbMagenta: {
    position: 'absolute',
    top: '36%',
    right: -95,
    width: 280,
    height: 280,
    borderRadius: 140,
    backgroundColor: 'rgba(217, 70, 239, 0.24)',
  },
  orbCyan: {
    position: 'absolute',
    bottom: -110,
    left: -60,
    width: 260,
    height: 260,
    borderRadius: 130,
    backgroundColor: 'rgba(56, 189, 248, 0.16)',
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
    backgroundColor: 'rgba(168, 85, 247, 0.26)',
    borderWidth: 1,
    borderColor: 'rgba(232, 121, 249, 0.38)',
  },
  logoGlassFrame: {
    width: 82,
    height: 82,
    borderRadius: 24,
    padding: 4,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.32)',
  },
  logoImg: {
    width: '100%',
    height: '100%',
    borderRadius: 19,
  },
  brandTitle: {
    fontSize: 26,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: -0.5,
  },
  powerPill: {
    marginTop: 7,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.09)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
  },
  powerTxt: {
    fontSize: 11,
    fontWeight: '700',
    color: '#E0E7FF',
    letterSpacing: 0.4,
  },
  glassCard: {
    overflow: 'hidden',
    backgroundColor: 'rgba(255, 255, 255, 0.09)',
    borderRadius: 28,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.22)',
    padding: 22,
    gap: 14,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 18 },
    shadowOpacity: 0.42,
    shadowRadius: 28,
    elevation: 14,
  },
  glassSpecularTop: {
    position: 'absolute',
    top: 0,
    left: 24,
    right: 24,
    height: 1.5,
    backgroundColor: 'rgba(255, 255, 255, 0.45)',
  },
  errorPill: {
    backgroundColor: 'rgba(244, 63, 94, 0.18)',
    borderWidth: 1,
    borderColor: 'rgba(251, 113, 133, 0.45)',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  errorTxt: {
    color: '#FFE4E6',
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
  inputBox: {
    backgroundColor: 'rgba(10, 15, 40, 0.56)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
    borderRadius: 16,
  },
  inputBoxFocused: {
    borderColor: '#C084FC',
    backgroundColor: 'rgba(15, 23, 56, 0.78)',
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
    color: '#FFFFFF',
  },
  eyeGlassBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
  },
  eyeTxt: {
    fontSize: 11,
    fontWeight: '700',
    color: '#DDD6FE',
  },
  ctaBtn: {
    marginTop: 6,
    height: 52,
    borderRadius: 17,
    overflow: 'hidden',
    backgroundColor: '#7C3AED',
    borderWidth: 1,
    borderColor: 'rgba(232, 121, 249, 0.52)',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#A855F7',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.45,
    shadowRadius: 18,
    elevation: 10,
  },
  ctaSpecular: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 22,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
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
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#34D399',
  },
  quietTxt: {
    fontSize: 11,
    fontWeight: '600',
    color: 'rgba(226, 232, 240, 0.62)',
    letterSpacing: 0.3,
  },
});
