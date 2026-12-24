import React, { useEffect } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  FadeIn,
  FadeInDown,
  FadeInUp,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { COLORS, FONT, RADIUS, SHADOWS } from '../lib/theme';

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
          scale.value = withSpring(0.968, { damping: 20, stiffness: 400 });
        }
      }}
      onPressOut={() => {
        if (!reduced) {
          scale.value = withSpring(1, { damping: 18, stiffness: 320 });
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
      entering={FadeIn.duration(160)}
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
      entering={FadeInDown.delay(Math.min(index * 28, 160)).duration(220)}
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
    .activeOffsetY(10)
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
          translateY.value = withTiming(320, { duration: 160 }, (finished) => {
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
  height = 76,
  style,
}: {
  height?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const reduced = useReducedMotion();
  const opacity = useSharedValue(0.65);

  useEffect(() => {
    if (reduced) {
      opacity.value = 0.75;
      return;
    }
    opacity.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 650 }),
        withTiming(0.5, { duration: 650 }),
      ),
      -1,
      true,
    );
  }, [reduced, opacity]);

  const pulseStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
  }));

  return <Animated.View style={[styles.skeletonCard, { height }, pulseStyle, style]} />;
}

export function AnimatedIconToggle({
  active,
  label,
  activeIcon,
  inactiveIcon,
  onPress,
}: {
  active: boolean;
  label: string;
  activeIcon: React.ComponentProps<typeof Ionicons>['name'];
  inactiveIcon: React.ComponentProps<typeof Ionicons>['name'];
  onPress: () => void;
}) {
  return (
    <PressableScale
      onPress={onPress}
      style={[
        styles.togglePill,
        active ? styles.togglePillOn : styles.togglePillOff,
      ]}
    >
      <Ionicons
        name={active ? activeIcon : inactiveIcon}
        size={13}
        color={active ? '#FFFFFF' : COLORS.muted}
      />
      <Text style={[styles.toggleTxt, active ? styles.toggleTxtOn : styles.toggleTxtOff]}>
        {label}
      </Text>
    </PressableScale>
  );
}

export function LottieLoader({ size = 28 }: { size?: number }) {
  return <ActivityIndicator size={size > 34 ? 'large' : 'small'} color={COLORS.primary} />;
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
      entering={reduced ? undefined : FadeInUp.duration(200)}
      style={styles.successFloat}
      pointerEvents="box-none"
    >
      <View style={styles.successCard}>
        <View style={styles.staticCheck}>
          <Ionicons name="checkmark-circle" size={18} color={COLORS.emerald} />
        </View>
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
    backgroundColor: '#EAE7DF',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  togglePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: 1,
  },
  togglePillOn: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  togglePillOff: {
    backgroundColor: COLORS.cardMuted,
    borderColor: COLORS.borderStrong,
  },
  toggleTxt: {
    ...FONT.bold,
    fontSize: 10.5,
  },
  toggleTxtOn: { color: '#FFFFFF' },
  toggleTxtOff: { color: COLORS.muted },
  successFloat: {
    position: 'absolute',
    left: 20,
    right: 20,
    top: 54,
    zIndex: 60,
    alignItems: 'center',
  },
  successCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    width: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: '#BBF7D0',
    paddingHorizontal: 14,
    paddingVertical: 9,
    ...SHADOWS.floating,
  },
  staticCheck: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: COLORS.emeraldSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  successTitle: {
    ...FONT.bold,
    fontSize: 12,
    color: COLORS.text,
  },
  successSub: {
    ...FONT.regular,
    fontSize: 10.5,
    color: COLORS.muted,
    marginTop: 1,
  },
});
