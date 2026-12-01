import React, { useEffect } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import LottieView from 'lottie-react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  FadeIn,
  FadeInDown,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { COLORS, RADIUS, SHADOWS } from '../lib/theme';

const LOADING_LOTTIE = require('../assets/lottie/loading-pulse.json');
const SUCCESS_LOTTIE = require('../assets/lottie/success-check.json');

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export function PressableScale({
  onPress,
  disabled,
  style,
  children,
}: {
  onPress?: () => void;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}) {
  const reduced = useReducedMotion();
  const scale = useSharedValue(1);

  const animStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  if (!onPress) {
    return <View style={style}>{children}</View>;
  }

  return (
    <AnimatedPressable
      disabled={disabled}
      onPress={onPress}
      onPressIn={() => {
        if (!reduced) {
          scale.value = withSpring(0.972, { damping: 18, stiffness: 360 });
        }
      }}
      onPressOut={() => {
        if (!reduced) {
          scale.value = withSpring(1, { damping: 16, stiffness: 300 });
        }
      }}
      style={[style, animStyle]}
    >
      {children}
    </AnimatedPressable>
  );
}

export function ScreenEnterView({
  screenKey,
  style,
  children,
}: {
  screenKey: string;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}) {
  const reduced = useReducedMotion();

  if (reduced) {
    return <View style={style}>{children}</View>;
  }

  return (
    <Animated.View
      key={screenKey}
      entering={FadeIn.duration(180)}
      style={style}
    >
      {children}
    </Animated.View>
  );
}

export function StaggerCard({
  index = 0,
  style,
  children,
}: {
  index?: number;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}) {
  const reduced = useReducedMotion();

  if (reduced) {
    return <View style={style}>{children}</View>;
  }

  return (
    <Animated.View
      entering={FadeInDown.delay(Math.min(index * 45, 270))
        .duration(340)
        .springify()
        .damping(17)}
      style={style}
    >
      {children}
    </Animated.View>
  );
}

export function SwipeDismissHandle({
  onDismiss,
  children,
  style,
}: {
  onDismiss: () => void;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const reduced = useReducedMotion();
  const translateY = useSharedValue(0);

  const pan = Gesture.Pan()
    .activeOffsetY(8)
    .onUpdate((e) => {
      if (e.translationY > 0) {
        translateY.value = e.translationY;
      }
    })
    .onEnd((e) => {
      if (e.translationY > 85 || e.velocityY > 650) {
        if (reduced) {
          runOnJS(onDismiss)();
        } else {
          translateY.value = withTiming(340, { duration: 180 }, (finished) => {
            if (finished) {
              runOnJS(onDismiss)();
            }
          });
        }
      } else {
        translateY.value = withSpring(0, { damping: 20, stiffness: 320 });
      }
    });

  const animatedSheet = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }],
  }));

  return (
    <GestureDetector gesture={pan}>
      <Animated.View style={[style, animatedSheet]}>{children}</Animated.View>
    </GestureDetector>
  );
}

export function SkeletonPulseCard({
  height = 84,
  style,
}: {
  height?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const reduced = useReducedMotion();
  const opacity = useSharedValue(0.6);

  useEffect(() => {
    if (reduced) {
      opacity.value = 0.75;
      return;
    }
    opacity.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 700 }),
        withTiming(0.45, { duration: 700 }),
      ),
      -1,
      true,
    );
  }, [reduced, opacity]);

  const pulseStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
  }));

  return (
    <Animated.View style={[styles.skeletonCard, { height }, pulseStyle, style]} />
  );
}

export function LottieLoader({ size = 40 }: { size?: number }) {
  const reduced = useReducedMotion();
  if (reduced) {
    return <View style={[styles.staticDot, { width: size * 0.5, height: size * 0.5 }]} />;
  }
  return (
    <LottieView
      source={LOADING_LOTTIE}
      autoPlay
      loop
      style={{ width: size, height: size }}
    />
  );
}

export function LottieSuccessBanner({
  visible,
  title,
  subtitle,
  onDone,
}: {
  visible: boolean;
  title: string;
  subtitle?: string;
  onDone: () => void;
}) {
  const reduced = useReducedMotion();

  useEffect(() => {
    if (!visible) return;
    const t = setTimeout(onDone, 2200);
    return () => clearTimeout(t);
  }, [visible, onDone]);

  if (!visible) return null;

  return (
    <Animated.View
      entering={reduced ? undefined : FadeIn.duration(180)}
      style={styles.successFloat}
      pointerEvents="box-none"
    >
      <View style={styles.successCard}>
        {reduced ? (
          <View style={styles.staticCheck}>
            <Text style={styles.staticCheckTxt}>✓</Text>
          </View>
        ) : (
          <LottieView
            source={SUCCESS_LOTTIE}
            autoPlay
            loop={false}
            style={{ width: 42, height: 42 }}
          />
        )}
        <View style={{ flex: 1 }}>
          <Text style={styles.successTitle}>{title}</Text>
          {subtitle ? <Text style={styles.successSub}>{subtitle}</Text> : null}
        </View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  skeletonCard: {
    borderRadius: RADIUS.lg,
    backgroundColor: '#E2E8F0',
    borderWidth: 1,
    borderColor: '#F1F5F9',
  },
  staticDot: {
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.primary,
  },
  successFloat: {
    position: 'absolute',
    left: 16,
    right: 16,
    top: 88,
    zIndex: 60,
    alignItems: 'center',
  },
  successCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    width: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: '#A7F3D0',
    paddingHorizontal: 14,
    paddingVertical: 10,
    ...SHADOWS.floating,
  },
  staticCheck: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: COLORS.emeraldSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  staticCheckTxt: {
    color: COLORS.emerald,
    fontSize: 16,
    fontWeight: '800',
  },
  successTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: COLORS.text,
  },
  successSub: {
    fontSize: 11,
    color: COLORS.muted,
    marginTop: 1,
  },
});
