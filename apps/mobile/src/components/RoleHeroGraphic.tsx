import React, { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import Animated, {
  FadeInDown,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { RADIUS, SHADOWS, FONT } from '../lib/theme';
import type { MobileSessionUser } from '../lib/types';

interface RoleHeroTheme {
  badge: string;
  headline: string;
  caption: string;
  bg: string;
  accentBg: string;
  badgeColor: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
}

const ROLE_HERO_THEMES: Record<MobileSessionUser['roleCode'], RoleHeroTheme> = {
  OWNER: {
    badge: 'OWNER COMMAND',
    headline: 'Business Overview',
    caption: 'Live sales, cashflow, stock & team control',
    bg: '#163A32',
    accentBg: 'rgba(255,255,255,0.14)',
    badgeColor: '#A7F3D0',
    icon: 'shield-checkmark-outline',
  },
  ACCOUNTANT: {
    badge: 'ACCOUNTS & GST',
    headline: 'Books & Compliance',
    caption: 'Sales bills, purchases, khata & day book',
    bg: '#1D353C',
    accentBg: 'rgba(255,255,255,0.14)',
    badgeColor: '#99F6E4',
    icon: 'calculator-outline',
  },
  SALES_MANAGER: {
    badge: 'SALES MANAGER',
    headline: 'Orders & Field Team',
    caption: 'Approvals, party growth & team coverage',
    bg: '#134E4A',
    accentBg: 'rgba(255,255,255,0.14)',
    badgeColor: '#99F6E4',
    icon: 'trending-up-outline',
  },
  SALES_REP: {
    badge: 'FIELD EXECUTIVE',
    headline: 'Field Visits & Orders',
    caption: 'Duty punch, dealer visits & collections',
    bg: '#7C2D12',
    accentBg: 'rgba(255,255,255,0.15)',
    badgeColor: '#FDBA74',
    icon: 'compass-outline',
  },
  STORE_MANAGER: {
    badge: 'WAREHOUSE & STORE',
    headline: 'Stock & Dispatch',
    caption: 'Batches, low stock alerts & deliveries',
    bg: '#362B22',
    accentBg: 'rgba(255,255,255,0.14)',
    badgeColor: '#FDE68A',
    icon: 'cube-outline',
  },
  TELECALLER: {
    badge: 'ORDER DESK',
    headline: 'Call & Order Desk',
    caption: 'Phone orders, party lookup & rate list',
    bg: '#243056',
    accentBg: 'rgba(255,255,255,0.15)',
    badgeColor: '#C7D2FE',
    icon: 'headset-outline',
  },
};

function RoleVisualArtwork({ roleCode }: { roleCode: MobileSessionUser['roleCode'] }) {
  const reduced = useReducedMotion();
  const pulse = useSharedValue(1);
  const floatY = useSharedValue(0);

  useEffect(() => {
    if (reduced) {
      pulse.value = 1;
      floatY.value = 0;
      return;
    }
    pulse.value = withRepeat(
      withSequence(withTiming(1.08, { duration: 1350 }), withTiming(1, { duration: 1350 })),
      -1,
      true,
    );
    floatY.value = withRepeat(
      withSequence(withTiming(-4, { duration: 1500 }), withTiming(0, { duration: 1500 })),
      -1,
      true,
    );
  }, [reduced, pulse, floatY]);

  const pulseStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pulse.value }],
  }));
  const floatStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: floatY.value }],
  }));

  if (roleCode === 'OWNER') {
    return (
      <View style={styles.artBox}>
        <Animated.View style={[styles.artHalo, pulseStyle]} />
        <Animated.View style={[styles.barsRow, floatStyle]}>
          <View style={[styles.barCol, { height: 18 }]} />
          <View style={[styles.barCol, { height: 28 }]} />
          <View style={[styles.barCol, { height: 22 }]} />
          <View style={[styles.barCol, { height: 36, backgroundColor: '#F3A683' }]} />
        </Animated.View>
        <View style={styles.floatingMiniIcon}>
          <Ionicons name="trending-up" size={12} color="#163A32" />
        </View>
      </View>
    );
  }

  if (roleCode === 'ACCOUNTANT') {
    return (
      <View style={styles.artBox}>
        <Animated.View style={[styles.artHalo, pulseStyle]} />
        <Animated.View style={[styles.centerEmblem, floatStyle]}>
          <MaterialCommunityIcons name="file-chart-outline" size={28} color="#FFFFFF" />
        </Animated.View>
        <View style={styles.floatingMiniIcon}>
          <Text style={styles.miniRupee}>₹</Text>
        </View>
      </View>
    );
  }

  if (roleCode === 'SALES_MANAGER') {
    return (
      <View style={styles.artBox}>
        <Animated.View style={[styles.artHalo, pulseStyle]} />
        <Animated.View style={[styles.centerEmblem, floatStyle]}>
          <MaterialCommunityIcons name="account-tie-outline" size={28} color="#FFFFFF" />
        </Animated.View>
        <View style={styles.floatingMiniIcon}>
          <Ionicons name="checkmark-done" size={12} color="#134E4A" />
        </View>
      </View>
    );
  }

  if (roleCode === 'SALES_REP') {
    return (
      <View style={styles.artBox}>
        <Animated.View style={[styles.artHalo, pulseStyle]} />
        <Animated.View style={[styles.centerEmblem, floatStyle]}>
          <Ionicons name="navigate" size={26} color="#FFFFFF" />
        </Animated.View>
        <View style={styles.floatingMiniIcon}>
          <Ionicons name="bag-handle" size={11} color="#7C2D12" />
        </View>
      </View>
    );
  }

  if (roleCode === 'STORE_MANAGER') {
    return (
      <View style={styles.artBox}>
        <Animated.View style={[styles.artHalo, pulseStyle]} />
        <Animated.View style={[styles.centerEmblem, floatStyle]}>
          <MaterialCommunityIcons name="package-variant-closed" size={28} color="#FFFFFF" />
        </Animated.View>
        <View style={styles.floatingMiniIcon}>
          <Ionicons name="barcode-outline" size={12} color="#362B22" />
        </View>
      </View>
    );
  }

  return (
    <View style={styles.artBox}>
      <Animated.View style={[styles.artHalo, pulseStyle]} />
      <Animated.View style={[styles.centerEmblem, floatStyle]}>
        <Ionicons name="headset" size={26} color="#FFFFFF" />
      </Animated.View>
      <View style={styles.floatingMiniIcon}>
        <Ionicons name="call" size={11} color="#243056" />
      </View>
    </View>
  );
}

export function RoleHeroGraphic({
  user,
  greetingPrefix,
}: {
  user: MobileSessionUser;
  greetingPrefix?: string;
}) {
  const theme = ROLE_HERO_THEMES[user.roleCode] ?? ROLE_HERO_THEMES.SALES_REP;
  const firstName = user.fullName.trim().split(/\s+/)[0] || user.roleName;

  return (
    <Animated.View
      entering={FadeInDown.duration(240)}
      style={[styles.card, { backgroundColor: theme.bg }]}
    >
      <View style={styles.leftCol}>
        <View style={[styles.badgeRow, { backgroundColor: theme.accentBg }]}>
          <Ionicons name={theme.icon} size={11} color={theme.badgeColor} />
          <Text style={[styles.badgeTxt, { color: theme.badgeColor }]}>{theme.badge}</Text>
        </View>

        <Text numberOfLines={1} style={styles.title}>
          {greetingPrefix ? `${greetingPrefix}, ${firstName}` : `${theme.headline}`}
        </Text>
        <Text numberOfLines={2} style={styles.caption}>
          {theme.caption}
        </Text>

        {user.branch?.name ? (
          <View style={styles.branchChip}>
            <Ionicons name="business-outline" size={10} color="rgba(255,255,255,0.85)" />
            <Text numberOfLines={1} style={styles.branchTxt}>
              {user.branch.name}
            </Text>
          </View>
        ) : null}
      </View>

      <RoleVisualArtwork roleCode={user.roleCode} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    borderRadius: RADIUS.xl,
    paddingHorizontal: 15,
    paddingVertical: 14,
    overflow: 'hidden',
    ...SHADOWS.card,
  },
  leftCol: {
    flex: 1,
    gap: 4,
  },
  badgeRow: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 9,
    paddingVertical: 4,
    marginBottom: 2,
  },
  badgeTxt: {
    ...FONT.extrabold,
    fontSize: 9.5,
    letterSpacing: 0.5,
  },
  title: {
    ...FONT.extrabold,
    fontSize: 17,
    color: '#FFFFFF',
    letterSpacing: -0.3,
  },
  caption: {
    ...FONT.regular,
    fontSize: 11.5,
    color: 'rgba(255,255,255,0.78)',
    lineHeight: 16,
  },
  branchChip: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 4,
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderRadius: RADIUS.pill,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  branchTxt: {
    ...FONT.semibold,
    fontSize: 10,
    color: 'rgba(255,255,255,0.9)',
  },
  artBox: {
    width: 78,
    height: 78,
    alignItems: 'center',
    justifyContent: 'center',
  },
  artHalo: {
    position: 'absolute',
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  centerEmblem: {
    width: 52,
    height: 52,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.18)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  barsRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.16)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
  },
  barCol: {
    width: 7,
    borderRadius: 3,
    backgroundColor: 'rgba(255,255,255,0.72)',
  },
  floatingMiniIcon: {
    position: 'absolute',
    right: 2,
    bottom: 4,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    ...SHADOWS.card,
  },
  miniRupee: {
    ...FONT.extrabold,
    fontSize: 12,
    color: '#1D353C',
  },
});
