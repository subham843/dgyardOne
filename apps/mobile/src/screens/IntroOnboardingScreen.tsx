import React, { useEffect, useRef, useState } from 'react';
import {
  Dimensions,
  FlatList,
  Platform,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import Animated, {
  FadeInDown,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { PressableScale } from '../components/MotionMobile';
import { COLORS, FONT, RADIUS, SHADOWS } from '../lib/theme';

const { width: SCREEN_W } = Dimensions.get('window');

interface IntroSlide {
  id: string;
  badge: string;
  title: string;
  subtitle: string;
  accent: string;
  softBg: string;
  highlights: string[];
}

const SLIDES: IntroSlide[] = [
  {
    id: 'billing',
    badge: '01 • SMART BILLING & STOCK',
    title: 'Fast GST Billing & Live Inventory',
    subtitle:
      'Generate GST invoices, estimates, and scan purchase bills with automatic HSN lookup — works smoothly even offline.',
    accent: COLORS.primary,
    softBg: '#E6EFEA',
    highlights: ['Auto HSN Search', 'Offline Billing', 'Instant PDF Share'],
  },
  {
    id: 'field',
    badge: '02 • FIELD SALES & ATTENDANCE',
    title: 'Verified Visits & Duty Check-In',
    subtitle:
      'Selfie + GPS attendance, dealer shop location lock, and one-tap order booking right from your customer visit.',
    accent: COLORS.violet,
    softBg: '#FCEBE4',
    highlights: ['Selfie + GPS', 'Dealer Geo-Lock', 'Quick Order'],
  },
  {
    id: 'roles',
    badge: '03 • BUILT FOR EVERY ROLE',
    title: 'Dedicated Role-Based Workspaces',
    subtitle:
      'Tailored home screens and controls for Owners, Accountants, Sales Managers, Store Managers, and Field Executives.',
    accent: '#0F4C5C',
    softBg: '#E4F1F5',
    highlights: ['Owner Control', 'Accounts & Khata', 'Team Sync'],
  },
];

function SlideIllustration({ slideId, isActive }: { slideId: string; isActive: boolean }) {
  const reduced = useReducedMotion();
  const floatY = useSharedValue(0);
  const pulse = useSharedValue(1);
  const tilt = useSharedValue(0);

  useEffect(() => {
    if (reduced || !isActive) {
      floatY.value = 0;
      pulse.value = 1;
      tilt.value = 0;
      return;
    }
    floatY.value = withRepeat(
      withSequence(
        withTiming(-8, { duration: 1500 }),
        withTiming(0, { duration: 1500 }),
      ),
      -1,
      true,
    );
    pulse.value = withRepeat(
      withSequence(
        withTiming(1.09, { duration: 1300 }),
        withTiming(1, { duration: 1300 }),
      ),
      -1,
      true,
    );
    tilt.value = withRepeat(
      withSequence(
        withTiming(2.5, { duration: 1800 }),
        withTiming(-2.5, { duration: 1800 }),
      ),
      -1,
      true,
    );
  }, [reduced, isActive, floatY, pulse, tilt]);

  const floatStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: floatY.value }],
  }));

  const counterFloatStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -floatY.value * 0.7 }, { rotate: `${tilt.value}deg` }],
  }));

  const pulseStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pulse.value }],
  }));

  if (slideId === 'billing') {
    return (
      <View style={styles.artStage}>
        <Animated.View style={[styles.orbHalo, { backgroundColor: '#DDECE4' }, pulseStyle]} />
        <Animated.View style={[styles.artCardPrimary, { backgroundColor: COLORS.primary }, floatStyle]}>
          <View style={styles.artCardTopRow}>
            <View style={styles.artIconCircle}>
              <Ionicons name="receipt-outline" size={24} color="#FFFFFF" />
            </View>
            <View style={styles.artPillLight}>
              <Text style={[styles.artPillLightTxt, { color: COLORS.primary }]}>GST READY</Text>
            </View>
          </View>
          <View style={styles.artLineLg} />
          <View style={styles.artLineSm} />
          <View style={styles.artMiniBars}>
            <View style={[styles.artBar, { height: 22 }]} />
            <View style={[styles.artBar, { height: 32 }]} />
            <View style={[styles.artBar, { height: 26 }]} />
            <View style={[styles.artBar, { height: 38, backgroundColor: '#F3A683' }]} />
          </View>
        </Animated.View>
        <Animated.View style={[styles.floatChipLeft, counterFloatStyle]}>
          <Ionicons name="pricetag" size={13} color={COLORS.primary} />
          <Text style={styles.floatChipTxt}>HSN Auto</Text>
        </Animated.View>
        <Animated.View style={[styles.floatChipRight, counterFloatStyle]}>
          <Ionicons name="checkmark-circle" size={13} color={COLORS.emerald} />
          <Text style={styles.floatChipTxt}>PDF Share</Text>
        </Animated.View>
      </View>
    );
  }

  if (slideId === 'field') {
    return (
      <View style={styles.artStage}>
        <Animated.View style={[styles.orbHalo, { backgroundColor: '#FAE2D8' }, pulseStyle]} />
        <Animated.View style={[styles.artCardPrimary, { backgroundColor: COLORS.violet }, floatStyle]}>
          <View style={styles.artCardTopRow}>
            <View style={styles.artIconCircle}>
              <Ionicons name="location" size={24} color="#FFFFFF" />
            </View>
            <View style={styles.artPillLight}>
              <Text style={[styles.artPillLightTxt, { color: COLORS.violet }]}>LIVE GPS</Text>
            </View>
          </View>
          <View style={styles.radarRingOuter}>
            <View style={styles.radarRingInner}>
              <Ionicons name="camera" size={22} color="#FFFFFF" />
            </View>
          </View>
        </Animated.View>
        <Animated.View style={[styles.floatChipLeft, counterFloatStyle]}>
          <Ionicons name="shield-checkmark" size={13} color={COLORS.emerald} />
          <Text style={styles.floatChipTxt}>Selfie Verified</Text>
        </Animated.View>
        <Animated.View style={[styles.floatChipRight, counterFloatStyle]}>
          <Ionicons name="bag-handle" size={13} color={COLORS.violet} />
          <Text style={styles.floatChipTxt}>Field Orders</Text>
        </Animated.View>
      </View>
    );
  }

  return (
    <View style={styles.artStage}>
      <Animated.View style={[styles.orbHalo, { backgroundColor: '#DAEAF0' }, pulseStyle]} />
      <Animated.View style={[styles.artCardPrimary, { backgroundColor: '#0F4C5C' }, floatStyle]}>
        <View style={styles.artCardTopRow}>
          <View style={styles.artIconCircle}>
            <MaterialCommunityIcons name="account-group-outline" size={25} color="#FFFFFF" />
          </View>
          <View style={styles.artPillLight}>
            <Text style={[styles.artPillLightTxt, { color: '#0F4C5C' }]}>ROLE UI</Text>
          </View>
        </View>
        <View style={styles.roleStackGrid}>
          {[
            { label: 'Owner', icon: 'shield-checkmark-outline' as const },
            { label: 'Accounts', icon: 'calculator-outline' as const },
            { label: 'Sales', icon: 'compass-outline' as const },
            { label: 'Store', icon: 'cube-outline' as const },
          ].map((r) => (
            <View key={r.label} style={styles.roleStackItem}>
              <Ionicons name={r.icon} size={13} color="#FFFFFF" />
              <Text style={styles.roleStackTxt}>{r.label}</Text>
            </View>
          ))}
        </View>
      </Animated.View>
      <Animated.View style={[styles.floatChipLeft, counterFloatStyle]}>
        <Ionicons name="cloud-done" size={13} color="#0F4C5C" />
        <Text style={styles.floatChipTxt}>Auto Sync</Text>
      </Animated.View>
      <Animated.View style={[styles.floatChipRight, counterFloatStyle]}>
        <Ionicons name="lock-closed" size={13} color={COLORS.primary} />
        <Text style={styles.floatChipTxt}>Access Control</Text>
      </Animated.View>
    </View>
  );
}

function PaginationDot({ active, accent }: { active: boolean; accent: string }) {
  const animStyle = useAnimatedStyle(() => ({
    width: withSpring(active ? 24 : 8, { damping: 18, stiffness: 260 }),
    backgroundColor: active ? accent : COLORS.borderStrong,
  }));
  return <Animated.View style={[styles.dot, animStyle]} />;
}

export function IntroOnboardingScreen({ onDone }: { onDone: () => void }) {
  const listRef = useRef<FlatList<IntroSlide>>(null);
  const [index, setIndex] = useState(0);

  const onViewableItemsChanged = useRef(
    ({ viewableItems }: { viewableItems: Array<{ index?: number | null }> }) => {
      const first = viewableItems[0]?.index;
      if (typeof first === 'number') {
        setIndex(first);
      }
    },
  ).current;

  const viewConfigRef = useRef({ viewAreaCoveragePercentThreshold: 50 }).current;
  const activeSlide = SLIDES[index] ?? SLIDES[0];
  const isLast = index >= SLIDES.length - 1;

  function handleNext() {
    if (isLast) {
      onDone();
      return;
    }
    const nextIdx = index + 1;
    listRef.current?.scrollToIndex({ index: nextIdx, animated: true });
    setIndex(nextIdx);
  }

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" />
      <View style={styles.topRow}>
        <View style={styles.stepPill}>
          <Text style={styles.stepPillTxt}>
            {index + 1} of {SLIDES.length}
          </Text>
        </View>
        {!isLast ? (
          <TouchableOpacity
            onPress={onDone}
            hitSlop={{ top: 10, bottom: 10, left: 12, right: 12 }}
            style={styles.skipBtn}
          >
            <Text style={styles.skipTxt}>Skip</Text>
          </TouchableOpacity>
        ) : (
          <View style={{ width: 48 }} />
        )}
      </View>

      <FlatList
        ref={listRef}
        data={SLIDES}
        keyExtractor={(item) => item.id}
        horizontal
        pagingEnabled
        bounces={false}
        showsHorizontalScrollIndicator={false}
        onViewableItemsChanged={onViewableItemsChanged}
        viewabilityConfig={viewConfigRef}
        renderItem={({ item, index: itemIdx }) => (
          <View style={[styles.slide, { width: SCREEN_W }]}>
            <SlideIllustration slideId={item.id} isActive={index === itemIdx} />

            <Animated.View entering={FadeInDown.duration(260)} style={styles.copyBox}>
              <View style={[styles.badgePill, { backgroundColor: item.softBg }]}>
                <Text style={[styles.badgeTxt, { color: item.accent }]}>{item.badge}</Text>
              </View>
              <Text style={styles.title}>{item.title}</Text>
              <Text style={styles.subtitle}>{item.subtitle}</Text>

              <View style={styles.highlightsRow}>
                {item.highlights.map((tag) => (
                  <View key={tag} style={styles.highlightChip}>
                    <Ionicons name="checkmark-circle" size={12} color={item.accent} />
                    <Text style={styles.highlightTxt}>{tag}</Text>
                  </View>
                ))}
              </View>
            </Animated.View>
          </View>
        )}
      />

      <View style={styles.bottomBar}>
        <View style={styles.dotsRow}>
          {SLIDES.map((s, idx) => (
            <PaginationDot key={s.id} active={idx === index} accent={activeSlide.accent} />
          ))}
        </View>

        <PressableScale
          onPress={handleNext}
          style={[styles.nextBtn, { backgroundColor: activeSlide.accent }]}
        >
          <Text style={styles.nextTxt}>{isLast ? 'Get Started' : 'Next'}</Text>
          <Ionicons name="arrow-forward" size={16} color="#FFFFFF" />
        </PressableScale>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.bg,
    paddingTop: Platform.OS === 'android' ? Math.max(StatusBar.currentHeight ?? 30, 26) + 10 : 54,
    paddingBottom: Platform.OS === 'android' ? 46 : 30,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 22,
    marginBottom: 8,
  },
  stepPill: {
    backgroundColor: COLORS.cardMuted,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 11,
    paddingVertical: 5,
  },
  stepPillTxt: { ...FONT.bold, fontSize: 11, color: COLORS.muted },
  skipBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  skipTxt: { ...FONT.bold, fontSize: 13, color: COLORS.muted },
  slide: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  artStage: {
    height: 250,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
  },
  orbHalo: {
    position: 'absolute',
    width: 220,
    height: 220,
    borderRadius: 110,
  },
  artCardPrimary: {
    width: 204,
    height: 156,
    borderRadius: 24,
    padding: 16,
    justifyContent: 'space-between',
    ...SHADOWS.floating,
  },
  artCardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  artIconCircle: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  artPillLight: {
    backgroundColor: '#FFFFFF',
    borderRadius: RADIUS.pill,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  artPillLightTxt: { ...FONT.extrabold, fontSize: 9.5, letterSpacing: 0.4 },
  artLineLg: {
    height: 8,
    width: '78%',
    borderRadius: 4,
    backgroundColor: 'rgba(255,255,255,0.32)',
  },
  artLineSm: {
    height: 7,
    width: '52%',
    borderRadius: 4,
    backgroundColor: 'rgba(255,255,255,0.2)',
  },
  artMiniBars: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    marginTop: 4,
  },
  artBar: {
    flex: 1,
    borderRadius: 5,
    backgroundColor: 'rgba(255,255,255,0.34)',
  },
  radarRingOuter: {
    alignSelf: 'center',
    width: 78,
    height: 78,
    borderRadius: 39,
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.28)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  radarRingInner: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: 'rgba(255,255,255,0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  roleStackGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  roleStackItem: {
    width: '47.5%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(255,255,255,0.16)',
    borderRadius: 9,
    paddingHorizontal: 8,
    paddingVertical: 7,
  },
  roleStackTxt: { ...FONT.bold, fontSize: 10.5, color: '#FFFFFF' },
  floatChipLeft: {
    position: 'absolute',
    left: 12,
    bottom: 22,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FFFFFF',
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 11,
    paddingVertical: 7,
    ...SHADOWS.card,
  },
  floatChipRight: {
    position: 'absolute',
    right: 10,
    top: 22,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FFFFFF',
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 11,
    paddingVertical: 7,
    ...SHADOWS.card,
  },
  floatChipTxt: { ...FONT.bold, fontSize: 11, color: COLORS.text },
  copyBox: {
    alignItems: 'center',
    gap: 10,
  },
  badgePill: {
    borderRadius: RADIUS.pill,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  badgeTxt: { ...FONT.extrabold, fontSize: 10, letterSpacing: 0.6 },
  title: {
    ...FONT.extrabold,
    fontSize: 23,
    color: COLORS.text,
    textAlign: 'center',
    letterSpacing: -0.4,
  },
  subtitle: {
    ...FONT.regular,
    fontSize: 13.5,
    color: COLORS.muted,
    textAlign: 'center',
    lineHeight: 20,
    paddingHorizontal: 6,
  },
  highlightsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
    marginTop: 6,
  },
  highlightChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FFFFFF',
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  highlightTxt: { ...FONT.semibold, fontSize: 11, color: COLORS.textSecondary },
  bottomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 24,
    paddingTop: 10,
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dot: {
    height: 8,
    borderRadius: 4,
  },
  nextBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 22,
    paddingVertical: 13,
    ...SHADOWS.card,
  },
  nextTxt: { ...FONT.bold, fontSize: 14, color: '#FFFFFF' },
});
