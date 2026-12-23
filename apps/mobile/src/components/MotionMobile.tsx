import React, { useEffect } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { COLORS, RADIUS, SHADOWS } from '../lib/theme';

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
  if (!onPress) {
    return <View style={style}>{children}</View>;
  }

  return (
    <TouchableOpacity
      activeOpacity={0.78}
      disabled={disabled}
      onPress={onPress}
      style={style}
    >
      {children}
    </TouchableOpacity>
  );
}

export function ScreenEnterView({
  screenKey: _screenKey,
  style,
  children,
}: {
  screenKey: string;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}) {
  return <View style={style}>{children}</View>;
}

export function StaggerCard({
  index: _index = 0,
  style,
  children,
}: {
  index?: number;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}) {
  return <View style={style}>{children}</View>;
}

export function SwipeDismissHandle({
  onDismiss: _onDismiss,
  children,
  style,
}: {
  onDismiss: () => void;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  return <View style={style}>{children}</View>;
}

export function SkeletonPulseCard({
  height = 84,
  style,
}: {
  height?: number;
  style?: StyleProp<ViewStyle>;
}) {
  return <View style={[styles.skeletonCard, { height }, style]} />;
}

export function LottieLoader({ size: _size = 40 }: { size?: number }) {
  return <ActivityIndicator size="small" color={COLORS.primary} />;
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
  useEffect(() => {
    if (!visible) return;
    const t = setTimeout(onDone, 2000);
    return () => clearTimeout(t);
  }, [visible, onDone]);

  if (!visible) return null;

  return (
    <View style={styles.successFloat} pointerEvents="box-none">
      <View style={styles.successCard}>
        <View style={styles.staticCheck}>
          <Text style={styles.staticCheckTxt}>✓</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.successTitle}>{title}</Text>
          {subtitle ? <Text style={styles.successSub}>{subtitle}</Text> : null}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  skeletonCard: {
    borderRadius: RADIUS.lg,
    backgroundColor: '#ECEAE3',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  successFloat: {
    position: 'absolute',
    left: 16,
    right: 16,
    top: 84,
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
    borderColor: '#BBF7D0',
    paddingHorizontal: 14,
    paddingVertical: 10,
    ...SHADOWS.floating,
  },
  staticCheck: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: COLORS.emeraldSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  staticCheckTxt: {
    color: COLORS.emerald,
    fontSize: 15,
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
