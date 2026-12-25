import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  BackHandler,
  Dimensions,
  Image,
  Linking,
  Modal,
  Platform,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { Ionicons } from '@expo/vector-icons';
import {
  PlusJakartaSans_400Regular,
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
  PlusJakartaSans_800ExtraBold,
  useFonts,
} from '@expo-google-fonts/plus-jakarta-sans';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import * as SecureStore from 'expo-secure-store';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import {
  PERMISSIONS,
  hasAnyPermission,
  isStaffAttendanceEligible,
  resolveStaffAttendancePhase,
  type StaffAttendancePhase,
} from '@dgyard/shared';
import { AttendancePromptModal } from './src/components/AttendancePromptModal';
import { InAppSelfieCameraHost } from './src/components/SelfieCameraModal';
import { IntroOnboardingScreen } from './src/screens/IntroOnboardingScreen';
import {
  LottieLoader,
  LottieSuccessBanner,
  PressableScale,
  ScreenEnterView,
} from './src/components/MotionMobile';
import {
  OFFLINE_MOBILE_TOKEN,
  clearStoredSession,
  ensureMobileSessionFresh,
  getStoredSession,
  mobileApiFetch,
  subscribeToMobileServerWaking,
  subscribeToSessionExpired,
  subscribeToSessionUserUpdated,
  warmUpMobileServer,
} from './src/lib/api';
import {
  cancelLocalAttendanceReminders,
  syncLocalAttendanceReminders,
} from './src/lib/attendance-reminders';
import {
  applyOtaReload,
  checkAndFetchOtaOnly,
  checkMobileUpdates,
  getCurrentMobileVersion,
  type MobileUpdateCheckResult,
} from './src/lib/app-updater';
import {
  configureForegroundNotifications,
  getAlreadyDeliveredKeys,
  getInitialNotificationTap,
  getPushRegistrationStatus,
  makeNotificationSignature,
  presentLocalAlertNotification,
  registerDevicePushToken,
  subscribeToIncomingNotifications,
  subscribeToNotificationResponses,
  unregisterDevicePushToken,
} from './src/lib/push-notifications';
import {
  clearTenantOfflineData,
  clearLocalCheckOutMark,
  enqueueOfflineAction,
  ensureMobileTenantScope,
  getCachedBusinessProfile,
  getLocalAttendanceMark,
  getPendingQueueCount,
  getSeenNotificationIds,
  getSyncSettings,
  saveSeenNotificationIds,
  setAutoSyncSetting,
} from './src/lib/offline-db';
import { runFullSync } from './src/lib/sync-engine';
import { COLORS, FONT, RADIUS, SHADOWS } from './src/lib/theme';
import type { MobileModuleKey, MobileSessionUser, SyncSettings } from './src/lib/types';
import { AccountsScreen } from './src/screens/AccountsScreen';
import { AppsLauncherScreen } from './src/screens/AppsLauncherScreen';
import { AttendanceScreen } from './src/screens/AttendanceScreen';
import { CollectionsScreen } from './src/screens/CollectionsScreen';
import { DayBookScreen } from './src/screens/DayBookScreen';
import { DealersScreen } from './src/screens/DealersScreen';
import { DeliveriesScreen } from './src/screens/DeliveriesScreen';
import { DeliveryChallansScreen } from './src/screens/DeliveryChallansScreen';
import { ExpensesScreen } from './src/screens/ExpensesScreen';
import { HomeScreen } from './src/screens/HomeScreen';
import { InventoryScreen } from './src/screens/InventoryScreen';
import { KhataScreen } from './src/screens/KhataScreen';
import { LoginScreen } from './src/screens/LoginScreen';
import { NotificationsScreen } from './src/screens/NotificationsScreen';
import { OrdersScreen } from './src/screens/OrdersScreen';
import { PayrollScreen } from './src/screens/PayrollScreen';
import { ProductsScreen } from './src/screens/ProductsScreen';
import { PurchasesScreen } from './src/screens/PurchasesScreen';
import { QuotationsScreen } from './src/screens/QuotationsScreen';
import { ReportsScreen } from './src/screens/ReportsScreen';
import { SalesScreen } from './src/screens/SalesScreen';
import { SettingsSyncScreen } from './src/screens/SettingsSyncScreen';
import { StaffTrackingScreen } from './src/screens/StaffTrackingScreen';
import { SuppliersScreen } from './src/screens/SuppliersScreen';
import { VisitsScreen } from './src/screens/VisitsScreen';

const MODULE_TITLES: Record<MobileModuleKey, string> = {
  home: 'Home',
  sales: 'Bills',
  products: 'Items',
  orders: 'Orders',
  apps: 'More',
  purchases: 'Purchases',
  inventory: 'Stock',
  dealers: 'Parties',
  suppliers: 'Suppliers',
  collections: 'Payments In',
  khata: 'Party Ledger',
  quotations: 'Estimates',
  challans: 'Challans',
  deliveries: 'Deliveries',
  visits: 'Field Visits',
  attendance: 'Attendance',
  payroll: 'Payroll',
  expenses: 'Expenses',
  accounts: 'Accounts',
  daybook: 'Day Book',
  reports: 'Reports',
  staff: 'Staff',
  tracking: 'Staff Map',
  notifications: 'Alerts',
  settings: 'Settings',
};

interface DockTabDef {
  key: MobileModuleKey;
  label: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  activeIcon: React.ComponentProps<typeof Ionicons>['name'];
}

function getRoleDockTabs(activeUser: MobileSessionUser | null): DockTabDef[] {
  const homeTab: DockTabDef = { key: 'home', label: 'Home', icon: 'home-outline', activeIcon: 'home' };
  const moreTab: DockTabDef = { key: 'apps', label: 'More', icon: 'grid-outline', activeIcon: 'grid' };
  if (!activeUser) return [homeTab, moreTab];

  const roleTabsMap: Record<MobileSessionUser['roleCode'], DockTabDef[]> = {
    OWNER: [
      { key: 'sales', label: 'Bills', icon: 'receipt-outline', activeIcon: 'receipt' },
      { key: 'products', label: 'Items', icon: 'cube-outline', activeIcon: 'cube' },
      { key: 'staff', label: 'Staff', icon: 'people-outline', activeIcon: 'people' },
    ],
    ACCOUNTANT: [
      { key: 'sales', label: 'Bills', icon: 'receipt-outline', activeIcon: 'receipt' },
      { key: 'purchases', label: 'Purchase', icon: 'cart-outline', activeIcon: 'cart' },
      { key: 'accounts', label: 'Accounts', icon: 'briefcase-outline', activeIcon: 'briefcase' },
    ],
    SALES_MANAGER: [
      { key: 'orders', label: 'Orders', icon: 'bag-handle-outline', activeIcon: 'bag-handle' },
      { key: 'sales', label: 'Bills', icon: 'receipt-outline', activeIcon: 'receipt' },
      { key: 'dealers', label: 'Parties', icon: 'people-outline', activeIcon: 'people' },
    ],
    SALES_REP: [
      { key: 'visits', label: 'Visits', icon: 'location-outline', activeIcon: 'location' },
      { key: 'orders', label: 'Orders', icon: 'bag-handle-outline', activeIcon: 'bag-handle' },
      { key: 'dealers', label: 'Parties', icon: 'people-outline', activeIcon: 'people' },
    ],
    STORE_MANAGER: [
      { key: 'inventory', label: 'Stock', icon: 'layers-outline', activeIcon: 'layers' },
      { key: 'products', label: 'Items', icon: 'cube-outline', activeIcon: 'cube' },
      { key: 'orders', label: 'Orders', icon: 'bag-handle-outline', activeIcon: 'bag-handle' },
    ],
    TELECALLER: [
      { key: 'orders', label: 'Orders', icon: 'bag-handle-outline', activeIcon: 'bag-handle' },
      { key: 'dealers', label: 'Parties', icon: 'people-outline', activeIcon: 'people' },
      { key: 'products', label: 'Rates', icon: 'pricetag-outline', activeIcon: 'pricetag' },
    ],
  };

  const candidates = roleTabsMap[activeUser.roleCode] ?? roleTabsMap.SALES_REP;
  return [
    homeTab,
    ...candidates.filter((t) => canOpenMobileModule(t.key, activeUser)),
    moreTab,
  ];
}

function canOpenMobileModule(
  mod: MobileModuleKey,
  activeUser: MobileSessionUser | null,
): boolean {
  if (!activeUser) return true;
  const perms = activeUser.permissions;
  switch (mod) {
    case 'home':
    case 'apps':
    case 'notifications':
    case 'settings':
      return true;
    case 'sales':
    case 'quotations':
    case 'challans':
      return hasAnyPermission(perms, [PERMISSIONS.SALES_VIEW, PERMISSIONS.SALES_CREATE]);
    case 'products':
      return hasAnyPermission(perms, [PERMISSIONS.PRODUCTS_VIEW, PERMISSIONS.PRODUCTS_MANAGE]);
    case 'orders':
      return hasAnyPermission(perms, [
        PERMISSIONS.ORDERS_BOOK,
        PERMISSIONS.ORDERS_VIEW_OWN,
        PERMISSIONS.ORDERS_VIEW_ALL,
      ]);
    case 'purchases':
      return hasAnyPermission(perms, [PERMISSIONS.PURCHASE_VIEW, PERMISSIONS.PURCHASE_MANAGE]);
    case 'inventory':
      return perms.includes(PERMISSIONS.INVENTORY_VIEW);
    case 'dealers':
      return hasAnyPermission(perms, [PERMISSIONS.DEALERS_VIEW, PERMISSIONS.DEALERS_VIEW_ASSIGNED]);
    case 'suppliers':
      return perms.includes(PERMISSIONS.SUPPLIERS_VIEW);
    case 'collections':
      return hasAnyPermission(perms, [PERMISSIONS.COLLECTIONS_VIEW, PERMISSIONS.COLLECTIONS_CREATE]);
    case 'khata':
      return hasAnyPermission(perms, [
        PERMISSIONS.COLLECTIONS_VIEW,
        PERMISSIONS.DEALERS_VIEW,
        PERMISSIONS.ACCOUNTING_VIEW,
      ]);
    case 'deliveries':
      return perms.includes(PERMISSIONS.DELIVERY_VIEW);
    case 'visits':
      return hasAnyPermission(perms, [PERMISSIONS.VISITS_SELF, PERMISSIONS.VISITS_VIEW_ALL]);
    case 'attendance':
      return activeUser.roleCode !== 'OWNER';
    case 'payroll':
      return hasAnyPermission(perms, [
        PERMISSIONS.STAFF_VIEW,
        PERMISSIONS.STAFF_MANAGE,
        PERMISSIONS.ACCOUNTING_VIEW,
        PERMISSIONS.ATTENDANCE_SELF,
      ]);
    case 'expenses':
      return hasAnyPermission(perms, [PERMISSIONS.EXPENSES_VIEW, PERMISSIONS.ATTENDANCE_SELF]);
    case 'accounts':
    case 'daybook':
      return perms.includes(PERMISSIONS.ACCOUNTING_VIEW);
    case 'reports':
      return hasAnyPermission(perms, [
        PERMISSIONS.REPORTS_SALES,
        PERMISSIONS.REPORTS_INVENTORY,
        PERMISSIONS.REPORTS_FINANCIAL,
        PERMISSIONS.REPORTS_STAFF,
      ]);
    case 'staff':
      return hasAnyPermission(perms, [PERMISSIONS.STAFF_VIEW, PERMISSIONS.STAFF_MANAGE]);
    case 'tracking':
      return perms.includes(PERMISSIONS.LOCATION_VIEW_TEAM);
    default:
      return false;
  }
}

function getAndroidTopInset(): number {
  if (Platform.OS !== 'android') return 0;
  return Math.max(StatusBar.currentHeight ?? 32, 28);
}

function getAndroidBottomInset(): number {
  if (Platform.OS !== 'android') return 10;
  const screenH = Dimensions.get('screen').height;
  const windowH = Dimensions.get('window').height;
  const statusH = StatusBar.currentHeight ?? 0;
  const reservedNav = screenH - windowH - statusH;
  // On Android 15+ Edge-to-Edge, window height covers the 3-button/gesture nav bar (reservedNav <= 20)
  return reservedNav > 32 ? 8 : 50;
}

const MOBILE_INTRO_SEEN_KEY = 'dgyard_mobile_intro_seen_v1';

export default function App() {
  const [booting, setBooting] = useState(true);
  const [introSeen, setIntroSeen] = useState(false);
  const [user, setUser] = useState<MobileSessionUser | null>(null);
  const [isOfflineToken, setIsOfflineToken] = useState(false);
  const [activeModule, setActiveModule] = useState<MobileModuleKey>('home');
  const [preselectDealerId, setPreselectDealerId] = useState<string | null>(null);

  const historyRef = useRef<MobileModuleKey[]>([]);
  const lastBackPressRef = useRef<number>(0);
  useFonts({
    PlusJakartaSans_400Regular,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
    PlusJakartaSans_800ExtraBold,
  });

  const [exitToast, setExitToast] = useState(false);

  const [attendancePhase, setAttendancePhase] = useState<StaffAttendancePhase>({
    isStaff: false,
    checkedIn: false,
    checkedOut: false,
    workingHoursEnded: false,
    promptType: 'NONE',
  });
  const [workingHours, setWorkingHours] = useState({ start: '09:00', end: '20:00' });
  const [attModalMode, setAttModalMode] = useState<'CHECK_IN' | 'CHECK_OUT' | null>(null);
  const [selfieCameraOpen, setSelfieCameraOpen] = useState(false);
  const checkInDismissedRef = useRef(false);
  const checkOutShownRef = useRef(false);

  const [online, setOnline] = useState(true);
  const [pendingCount, setPendingCount] = useState(0);
  const [syncSettings, setSyncSettings] = useState<SyncSettings>({
    autoSync: true,
    lastSyncAt: null,
  });
  const [syncing, setSyncing] = useState(false);
  const [serverWaking, setServerWaking] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [updatePrompt, setUpdatePrompt] = useState<MobileUpdateCheckResult | null>(null);
  const updateCheckedAtRef = useRef<number>(0);
  const pushRegistrationDoneRef = useRef(false);
  const activeSessionScopeRef = useRef<string | null>(null);
  const [lottieSuccess, setLottieSuccess] = useState<{ title: string; subtitle?: string } | null>(
    null,
  );
  const bootDoneRef = useRef(false);
  const syncInFlight = useRef(false);
  const lastNotifFetchAtRef = useRef(0);

  useEffect(() => {
    activeSessionScopeRef.current = user ? `${user.business.id}:${user.memberId}` : null;
  }, [user?.business?.id, user?.memberId]);

  const refreshUnreadNotifications = useCallback(
    async (targetUser?: MobileSessionUser | null, force = false) => {
      const activeUser = targetUser ?? user;
      if (!activeUser || !online || isOfflineToken) return;
      const now = Date.now();
      if (!force && now - lastNotifFetchAtRef.current < 15_000) return;
      lastNotifFetchAtRef.current = now;
      const reqScope = `${activeUser.business.id}:${activeUser.memberId}`;
      try {
        const rows = await mobileApiFetch<
          Array<{
            id: string;
            eventType: string;
            title: string;
            body: string;
            imageUrl?: string | null;
            targetScreen?: string | null;
            readAt: string | null;
            createdAt: string;
          }>
        >('/notifications');
        if (activeSessionScopeRef.current !== reqScope) return;
        if (!Array.isArray(rows)) return;

        const unread = rows.filter((n) => !n.readAt);
        setUnreadCount(unread.length);

        const [seenIds, deliveredKeys] = await Promise.all([
          getSeenNotificationIds(activeUser.memberId),
          getAlreadyDeliveredKeys(),
        ]);
        const seenSet = new Set(seenIds ?? []);

        const newlyObserved = unread.filter((n) => {
          if (seenSet.has(n.id) || deliveredKeys.ids.has(n.id)) return false;
          const sig = makeNotificationSignature(n.title, n.body);
          if (deliveredKeys.sigs.has(sig)) return false;
          return true;
        });

        // When FCM/Expo remote push is ACTIVE, Android already delivers notifications
        // in killed, background, and foreground states — never re-emit local duplicates from polling.
        const remotePushActive =
          pushRegistrationDoneRef.current && getPushRegistrationStatus().state === 'ACTIVE';

        if (!remotePushActive && pushRegistrationDoneRef.current && newlyObserved.length > 0) {
          const nowMs = Date.now();
          const candidates =
            seenIds === null
              ? newlyObserved.filter((n) => nowMs - new Date(n.createdAt).getTime() <= 120_000)
              : newlyObserved;
          const toPresent = candidates.slice(0, 3).reverse();
          for (const alert of toPresent) {
            await presentLocalAlertNotification({
              notificationId: alert.id,
              title: alert.title,
              body: alert.body,
              imageUrl: alert.imageUrl ?? null,
              eventType: alert.eventType,
              targetScreen: alert.targetScreen ?? null,
            });
          }
        }

        if (
          newlyObserved.some(
            (a) =>
              a.eventType === 'CUSTOM_ANNOUNCEMENT' &&
              a.title.toLowerCase().includes('app update'),
          )
        ) {
          void checkMobileUpdates().then((res) => {
            if (res.otaReady || res.storeUpdate) {
              setUpdatePrompt(res);
            }
          });
        }

        await saveSeenNotificationIds(activeUser.memberId, [
          ...(seenIds ?? []),
          ...rows.map((r) => r.id),
        ]);
      } catch {
        // Ignore transient network errors for background badge polling
      }
    },
    [user, online, isOfflineToken],
  );

  const navigateTo = useCallback(
    (next: MobileModuleKey) => {
      const target = canOpenMobileModule(next, user) ? next : 'notifications';
      setActiveModule((curr) => {
        if (curr === target) return curr;
        const filtered = historyRef.current.filter((m) => m !== target);
        filtered.push(curr);
        historyRef.current = filtered.slice(-15);
        return target;
      });
    },
    [user],
  );

  const handleBackNavigation = useCallback((): boolean => {
    if (!user) return false;

    if (historyRef.current.length > 0) {
      const prev = historyRef.current.pop()!;
      setActiveModule(prev);
      return true;
    }

    if (activeModule !== 'home') {
      const roleDockKeys = getRoleDockTabs(user).map((t) => t.key);
      const fallback: MobileModuleKey = roleDockKeys.includes(activeModule) ? 'home' : 'apps';
      setActiveModule(fallback);
      return true;
    }

    const now = Date.now();
    if (now - lastBackPressRef.current < 2000) {
      return false; // Second press within 2s exits cleanly
    }
    lastBackPressRef.current = now;
    setExitToast(true);
    setTimeout(() => setExitToast(false), 2000);
    return true;
  }, [user, activeModule]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', handleBackNavigation);
    return () => sub.remove();
  }, [handleBackNavigation]);

  const refreshAttendanceGate = useCallback(
    async (
      targetUser: MobileSessionUser | null,
      openCheckInLandFirst = false,
      offlineOverride?: boolean,
      onlineOverride?: boolean,
    ) => {
      if (!isStaffAttendanceEligible(targetUser)) {
        setAttendancePhase({
          isStaff: false,
          checkedIn: false,
          checkedOut: false,
          workingHoursEnded: false,
          promptType: 'NONE',
        });
        setAttModalMode(null);
        void cancelLocalAttendanceReminders(targetUser?.memberId);
        return;
      }

      const sessionSnapshot = await getStoredSession();
      const effectiveOffline =
        offlineOverride !== undefined
          ? offlineOverride
          : sessionSnapshot.accessToken === OFFLINE_MOBILE_TOKEN;
      const effectiveOnline = onlineOverride !== undefined ? onlineOverride : online;

      const [initialLocalMark, cachedBiz] = await Promise.all([
        getLocalAttendanceMark(targetUser!.memberId),
        getCachedBusinessProfile(),
      ]);
      let localMark = initialLocalMark;
      let start = cachedBiz?.workingHoursStart || '09:00';
      let end = cachedBiz?.workingHoursEnd || '20:00';
      let todayRecord: { checkInAt?: string | null; checkOutAt?: string | null } | null = null;

      if (effectiveOnline && !effectiveOffline && sessionSnapshot.accessToken) {
        try {
          const [attRes, prefRes] = await Promise.allSettled([
            mobileApiFetch<{
              myShift?: { shiftStart?: string; shiftEnd?: string };
              records: Array<{ memberId: string; checkInAt: string | null; checkOutAt: string | null }>;
            }>('/attendance/dashboard'),
            mobileApiFetch<{ workingHoursStart?: string; workingHoursEnd?: string }>(
              '/business/preferences',
            ),
          ]);
          if (prefRes.status === 'fulfilled') {
            start = prefRes.value.workingHoursStart || start;
            end = prefRes.value.workingHoursEnd || end;
          }
          if (attRes.status === 'fulfilled') {
            todayRecord =
              attRes.value.records.find((r) => r.memberId === targetUser!.memberId) ?? null;
            if (attRes.value.myShift?.shiftStart) start = attRes.value.myShift.shiftStart;
            if (attRes.value.myShift?.shiftEnd) end = attRes.value.myShift.shiftEnd;
            const todayIst = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
            if (
              todayRecord?.checkInAt &&
              !todayRecord.checkOutAt &&
              localMark.checkOutDate === todayIst
            ) {
              await clearLocalCheckOutMark(targetUser!.memberId, todayIst);
              localMark = { ...localMark, checkOutDate: null, checkOutAt: null };
            }
          }
        } catch {
          // Offline fallback continues cleanly
        }
      }

      setWorkingHours({ start, end });
      const phase = resolveStaffAttendancePhase({
        user: targetUser,
        todayRecord,
        localCheckInDate: localMark.checkInDate,
        localCheckOutDate: localMark.checkOutDate,
        workingHoursEnd: end,
      });
      setAttendancePhase(phase);

      void syncLocalAttendanceReminders({
        user: targetUser,
        attendancePhase: phase,
        shiftStart: start,
        shiftEnd: end,
      });

      if (phase.promptType === 'CHECK_IN' && !checkInDismissedRef.current) {
        if (openCheckInLandFirst) {
          setActiveModule('attendance');
        }
        setAttModalMode('CHECK_IN');
      } else if (phase.promptType === 'CHECK_OUT' && !checkOutShownRef.current) {
        checkOutShownRef.current = true;
        setAttModalMode('CHECK_OUT');
      }
    },
    [online],
  );

  const refreshSyncMeta = useCallback(async () => {
    const [cnt, settings, session] = await Promise.all([
      getPendingQueueCount(),
      getSyncSettings(),
      getStoredSession(),
    ]);
    setPendingCount(cnt);
    setSyncSettings(settings);
    setIsOfflineToken(session.accessToken === OFFLINE_MOBILE_TOKEN);
  }, []);

  const triggerSync = useCallback(
    async (retryFailed = false) => {
      if (!user || syncInFlight.current || isOfflineToken) return;
      syncInFlight.current = true;
      setSyncing(true);
      try {
        await runFullSync(retryFailed);
        await refreshSyncMeta();
      } finally {
        syncInFlight.current = false;
        setSyncing(false);
      }
    },
    [user, isOfflineToken, refreshSyncMeta],
  );

  const resetLocalSessionState = useCallback(() => {
    void cancelLocalAttendanceReminders();
    historyRef.current = [];
    activeSessionScopeRef.current = null;
    pushRegistrationDoneRef.current = false;
    checkInDismissedRef.current = false;
    checkOutShownRef.current = false;
    syncInFlight.current = false;
    setUnreadCount(0);
    setAttModalMode(null);
    setAttendancePhase({
      isStaff: false,
      checkedIn: false,
      checkedOut: false,
      workingHoursEnded: false,
      promptType: 'NONE',
    });
    setUser(null);
    setIsOfflineToken(false);
    setActiveModule('home');
  }, []);

  useEffect(() => {
    const unsubExp = subscribeToSessionExpired(() => {
      resetLocalSessionState();
    });
    const unsubUser = subscribeToSessionUserUpdated((updatedUser) => {
      setUser(updatedUser);
    });
    const unsubWaking = subscribeToMobileServerWaking((waking) => {
      setServerWaking(waking);
    });
    return () => {
      unsubExp();
      unsubUser();
      unsubWaking();
    };
  }, [resetLocalSessionState]);

  useEffect(() => {
    void ImagePicker.getPendingResultAsync().catch(() => null);
  }, []);

  useEffect(() => {
    if (bootDoneRef.current) return;
    bootDoneRef.current = true;
    void (async () => {
      let restoredUser: MobileSessionUser | null = null;
      let offline = false;
      let netUp = true;
      try {
        const [session, net, introFlag] = await Promise.all([
          getStoredSession(),
          NetInfo.fetch(),
          SecureStore.getItemAsync(MOBILE_INTRO_SEEN_KEY).catch(() => null),
        ]);
        setIntroSeen(introFlag === '1');
        netUp = Boolean(net.isConnected && net.isInternetReachable !== false);
        setOnline(netUp);

        if (session.accessToken && session.user) {
          offline = session.accessToken === OFFLINE_MOBILE_TOKEN;
          await ensureMobileTenantScope(`${session.user.business.id}:${session.user.memberId}`);
          setIsOfflineToken(offline);
          restoredUser = session.user;
          setUser(session.user);
        }
        await refreshSyncMeta();

        // Check briefly on splash so fresh Play Store installs apply available OTA immediately before first screen
        if (!offline && netUp) {
          updateCheckedAtRef.current = Date.now();
          const bootOtaPromise = checkAndFetchOtaOnly();
          const bootOtaReady = await Promise.race<boolean>([
            bootOtaPromise,
            new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 4500)),
          ]);
          if (bootOtaReady) {
            await applyOtaReload();
          } else {
            void bootOtaPromise.then((lateOtaReady) => {
              if (lateOtaReady) {
                setUpdatePrompt({
                  currentVersion: getCurrentMobileVersion(),
                  otaReady: true,
                  storeUpdate: null,
                });
              }
            });
          }
        }
      } finally {
        setBooting(false);
      }

      if (!offline && netUp) {
        void warmUpMobileServer();
        void checkMobileUpdates({ skipOta: true }).then((res) => {
          if (res.otaReady || res.storeUpdate) {
            setUpdatePrompt(res);
          }
        });
      }
      if (restoredUser) {
        let activeUser = restoredUser;
        if (!offline && netUp) {
          const fresh = await ensureMobileSessionFresh();
          const post = await getStoredSession();
          if (!post.accessToken || !post.user) {
            return;
          }
          activeUser = fresh ?? post.user;
        }
        await refreshAttendanceGate(activeUser, true, offline, netUp);
      }
    })();
  }, [refreshSyncMeta, refreshAttendanceGate]);

  useEffect(() => {
    configureForegroundNotifications();
    const unsubTap = subscribeToNotificationResponses((targetMod, notificationId) => {
      if (notificationId) {
        void mobileApiFetch(`/notifications/${notificationId}/read`, { method: 'PATCH' }).catch(
          () => {},
        );
      }
      navigateTo(targetMod);
    });
    const unsubIncoming = subscribeToIncomingNotifications((info) => {
      if (
        info.eventType === 'CUSTOM_ANNOUNCEMENT' &&
        info.title?.toLowerCase().includes('app update')
      ) {
        void checkMobileUpdates().then((res) => {
          if (res.otaReady || res.storeUpdate) {
            setUpdatePrompt(res);
          }
        });
      }
      void refreshUnreadNotifications();
    });
    return () => {
      unsubTap();
      unsubIncoming();
    };
  }, [navigateTo, refreshUnreadNotifications]);

  useEffect(() => {
    if (!user || !online || isOfflineToken) return;
    let cancelled = false;
    void (async () => {
      await registerDevicePushToken();
      if (cancelled) return;
      pushRegistrationDoneRef.current = true;

      const coldTap = await getInitialNotificationTap();
      if (cancelled) return;
      if (coldTap) {
        if (coldTap.notificationId) {
          await mobileApiFetch(`/notifications/${coldTap.notificationId}/read`, {
            method: 'PATCH',
          }).catch(() => {});
        }
        navigateTo(coldTap.moduleKey);
      }

      await refreshUnreadNotifications(user);
    })();

    if (Date.now() - updateCheckedAtRef.current > 2 * 60 * 1000) {
      updateCheckedAtRef.current = Date.now();
      void checkMobileUpdates().then((res) => {
        if (res.otaReady || res.storeUpdate) {
          setUpdatePrompt(res);
        }
      });
    }
    return () => {
      cancelled = true;
    };
  }, [user, online, isOfflineToken, navigateTo, refreshUnreadNotifications]);

  useEffect(() => {
    if (!user) return;
    void refreshUnreadNotifications(user);
    const timer = setInterval(() => {
      if (isStaffAttendanceEligible(user) && !(attendancePhase.checkedIn && attendancePhase.checkedOut)) {
        void refreshAttendanceGate(user, false);
      }
      void refreshUnreadNotifications(user);
    }, 60_000);
    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void (async () => {
          if (online && !isOfflineToken) {
            void warmUpMobileServer();
            const fresh = await ensureMobileSessionFresh();
            if (!fresh) return;
            await registerDevicePushToken();
            if (Date.now() - updateCheckedAtRef.current > 2 * 60 * 1000) {
              updateCheckedAtRef.current = Date.now();
              void checkMobileUpdates().then((res) => {
                if (res.otaReady || res.storeUpdate) {
                  setUpdatePrompt(res);
                }
              });
            }
          }
          await refreshUnreadNotifications(user, true);
          await refreshAttendanceGate(user, false);
        })();
      }
    });
    return () => {
      clearInterval(timer);
      appStateSub.remove();
    };
  }, [
    user,
    online,
    isOfflineToken,
    attendancePhase.checkedIn,
    attendancePhase.checkedOut,
    refreshAttendanceGate,
    refreshUnreadNotifications,
  ]);

  useEffect(() => {
    if (user && activeModule !== 'notifications') {
      void refreshUnreadNotifications(user);
    }
  }, [user, activeModule, refreshUnreadNotifications]);

  // Continuous live GPS tracking from Check-In until Check-Out
  useEffect(() => {
    if (
      !user ||
      !attendancePhase.checkedIn ||
      attendancePhase.checkedOut ||
      !hasAnyPermission(user.permissions, [PERMISSIONS.LOCATION_SHARE_SELF])
    ) {
      return;
    }

    let cancelled = false;
    const captureAndSendPing = async () => {
      try {
        const perm = await Location.getForegroundPermissionsAsync();
        if (perm.status !== 'granted' || cancelled) return;
        const pos = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        });
        if (cancelled) return;
        const payload = {
          pings: [
            {
              recordedAt: new Date().toISOString(),
              latitude: pos.coords.latitude,
              longitude: pos.coords.longitude,
              accuracy: pos.coords.accuracy ?? undefined,
            },
          ],
        };
        if (online && !isOfflineToken) {
          try {
            await mobileApiFetch('/tracking/pings', {
              method: 'POST',
              body: JSON.stringify(payload),
            });
            return;
          } catch {
            // Queue offline below if network blip
          }
        }
        await enqueueOfflineAction('LOCATION_PINGS', payload);
        await refreshSyncMeta();
      } catch {
        // Ignore transient GPS timeout
      }
    };

    void captureAndSendPing();
    const intervalId = setInterval(() => {
      void captureAndSendPing();
    }, 120_000);

    return () => {
      cancelled = true;
      clearInterval(intervalId);
    };
  }, [
    user,
    attendancePhase.checkedIn,
    attendancePhase.checkedOut,
    online,
    isOfflineToken,
    refreshSyncMeta,
  ]);

  useEffect(() => {
    const unsub = NetInfo.addEventListener((state) => {
      const isUp = Boolean(state.isConnected && state.isInternetReachable !== false);
      setOnline(isUp);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (online && syncSettings.autoSync && user && !isOfflineToken) {
      void triggerSync(false);
    }
  }, [online, syncSettings.autoSync, user, isOfflineToken, triggerSync]);

  async function handleToggleAutoSync(enabled: boolean) {
    await setAutoSyncSetting(enabled);
    await refreshSyncMeta();
  }

  async function handleLogout() {
    try {
      const { refreshToken, accessToken } = await getStoredSession();
      if (accessToken && accessToken !== OFFLINE_MOBILE_TOKEN) {
        await unregisterDevicePushToken();
        await mobileApiFetch('/auth/logout', {
          method: 'POST',
          body: JSON.stringify({ refreshToken: refreshToken ?? undefined }),
        });
      }
    } catch {
      // Offline sign-out always succeeds locally
    }
    await clearStoredSession();
    await clearTenantOfflineData();
    resetLocalSessionState();
  }

  if (booting) {
    return (
      <GestureHandlerRootView style={{ flex: 1 }}>
        <View style={styles.center}>
          <Image
            source={require('./assets/icon.png')}
            style={{ width: 64, height: 64, borderRadius: 16, marginBottom: 14 }}
          />
          <LottieLoader size={48} />
          <Text style={{ marginTop: 10, fontSize: 16, fontWeight: '800', color: COLORS.text }}>
            D.G.Yard One
          </Text>
          <Text style={{ marginTop: 2, fontSize: 11, fontWeight: '700', color: COLORS.primary }}>
            Universal Business ERP
          </Text>
        </View>
      </GestureHandlerRootView>
    );
  }

  const updatePromptModal = (
    <Modal
      visible={updatePrompt !== null}
      transparent
      animationType="none"
      onRequestClose={() => {
        if (!updatePrompt?.storeUpdate?.forceUpdate) setUpdatePrompt(null);
      }}
    >
      <View style={styles.updateBackdrop}>
        <View style={styles.updateCard}>
          <Text style={styles.updateBadge}>
            {updatePrompt?.otaReady ? 'INSTANT UPDATE READY' : 'APP UPDATE AVAILABLE'}
          </Text>
          <Text style={styles.updateTitle}>
            {updatePrompt?.otaReady
              ? 'New UI & Fixes Downloaded'
              : `Version ${updatePrompt?.storeUpdate?.latestVersion ?? ''} Ready`}
          </Text>
          <Text style={styles.updateSub}>
            {updatePrompt?.otaReady
              ? `Installed v${getCurrentMobileVersion()}. Tap below to reload and apply instant improvements.`
              : updatePrompt?.storeUpdate?.releaseNotes ||
                `You are running v${updatePrompt?.currentVersion ?? getCurrentMobileVersion()}. Update D.G.Yard One from Google Play Store for the latest improvements.`}
          </Text>
          <View style={styles.updateBtns}>
            {!updatePrompt?.storeUpdate?.forceUpdate && (
              <TouchableOpacity
                onPress={() => setUpdatePrompt(null)}
                style={styles.updateLaterBtn}
              >
                <Text style={styles.updateLaterTxt}>Later</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              onPress={() => {
                if (updatePrompt?.otaReady) {
                  void applyOtaReload();
                } else if (updatePrompt?.storeUpdate?.storeUrl) {
                  void Linking.openURL(updatePrompt.storeUpdate.storeUrl);
                } else {
                  setUpdatePrompt(null);
                  if (user) {
                    navigateTo('settings');
                  }
                }
              }}
              style={styles.updateNowBtn}
            >
              <Text style={styles.updateNowTxt}>
                {updatePrompt?.otaReady
                  ? 'Restart App'
                  : updatePrompt?.storeUpdate?.storeUrl
                    ? 'Update on Google Play'
                    : 'OK'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );

  if (!introSeen) {
    return (
      <GestureHandlerRootView style={{ flex: 1 }}>
        <View style={[styles.root, { backgroundColor: COLORS.bg }]}>
          <IntroOnboardingScreen
            onDone={() => {
              setIntroSeen(true);
              void SecureStore.setItemAsync(MOBILE_INTRO_SEEN_KEY, '1').catch(() => {});
            }}
          />
          {updatePromptModal}
        </View>
      </GestureHandlerRootView>
    );
  }

  if (!user) {
    return (
      <GestureHandlerRootView style={{ flex: 1 }}>
        <View style={[styles.root, { backgroundColor: COLORS.bg }]}>
          {serverWaking && (
            <View style={[styles.wakeupBanner, { top: getAndroidTopInset() + 6 }]}>
              <ActivityIndicator size="small" color={COLORS.amber} />
              <Text style={styles.wakeupTxt}>Starting server, please wait...</Text>
            </View>
          )}
          <LoginScreen
            onReplayIntro={() => setIntroSeen(false)}
            onLoggedIn={(u, isOffline = false) => {
              historyRef.current = [];
              activeSessionScopeRef.current = `${u.business.id}:${u.memberId}`;
              pushRegistrationDoneRef.current = false;
              checkInDismissedRef.current = false;
              checkOutShownRef.current = false;
              syncInFlight.current = false;
              setUnreadCount(0);
              setIsOfflineToken(isOffline);
              void ensureMobileTenantScope(`${u.business.id}:${u.memberId}`).then(async () => {
                setUser(u);
                setActiveModule('home');
                await refreshSyncMeta();
                await refreshAttendanceGate(u, true, isOffline);
              });
            }}
          />
          {updatePromptModal}
        </View>
      </GestureHandlerRootView>
    );
  }

  const perms = user.permissions;
  const visibleDock = getRoleDockTabs(user);
  const isSubModule = !visibleDock.some((d) => d.key === activeModule);
  const canGoBack = isSubModule || activeModule !== 'home';

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <View style={styles.root}>
      <StatusBar barStyle="dark-content" />
      {serverWaking && (
        <View style={[styles.wakeupBanner, { top: getAndroidTopInset() + 6 }]}>
          <ActivityIndicator size="small" color={COLORS.amber} />
          <Text style={styles.wakeupTxt}>Starting server, please wait...</Text>
        </View>
      )}

      {/* Apple iOS Compact Header */}
      <View style={[styles.header, { paddingTop: getAndroidTopInset() + 7 }]}>
        <View style={styles.headerLeft}>
          {canGoBack ? (
            <PressableScale onPress={() => void handleBackNavigation()} style={styles.backPill}>
              <Ionicons name="chevron-back" size={14} color={COLORS.primary} />
              <Text style={styles.backPillTxt}>Back</Text>
            </PressableScale>
          ) : (
            <View style={styles.companyAvatarBadge}>
              <Text style={styles.companyAvatarTxt}>
                {user.business.name
                  .trim()
                  .split(/\s+/)
                  .slice(0, 2)
                  .map((p) => p[0]?.toUpperCase() || '')
                  .join('') || 'CO'}
              </Text>
            </View>
          )}
          <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={styles.headerTitle}>
              {activeModule === 'home'
                ? user.business.name
                : activeModule === 'dealers' &&
                    hasAnyPermission(perms, [PERMISSIONS.DEALERS_VIEW, PERMISSIONS.DEALERS_MANAGE])
                  ? 'Parties'
                  : activeModule === 'products' && !perms.includes(PERMISSIONS.PRODUCTS_MANAGE)
                    ? 'Item Rates'
                    : MODULE_TITLES[activeModule]}
            </Text>
            <Text numberOfLines={1} style={styles.headerSub}>
              {activeModule === 'home'
                ? `${user.fullName} • ${user.roleName}`
                : `${user.business.name} • ${user.roleName}`}
            </Text>
          </View>
        </View>

        <PressableScale
          onPress={() => navigateTo('notifications')}
          style={[
            styles.bellBtn,
            activeModule === 'notifications' && styles.bellBtnActive,
          ]}
        >
          <Ionicons
            name={activeModule === 'notifications' ? 'notifications' : 'notifications-outline'}
            size={16}
            color={activeModule === 'notifications' ? COLORS.primary : COLORS.text}
          />
          {unreadCount > 0 && (
            <View style={styles.bellBadge}>
              <Text style={styles.bellBadgeTxt}>
                {unreadCount > 99 ? '99+' : unreadCount}
              </Text>
            </View>
          )}
        </PressableScale>

        <PressableScale
          onPress={() => {
            if (isOfflineToken && online) {
              void handleLogout();
            } else {
              void triggerSync(false);
            }
          }}
          style={[
            styles.syncPill,
            { backgroundColor: online ? COLORS.emeraldSoft : COLORS.amberSoft },
          ]}
        >
          <Ionicons
            name={syncing ? 'sync' : online ? 'cloud-done-outline' : 'cloud-offline-outline'}
            size={13}
            color={online ? COLORS.emerald : COLORS.amber}
          />
          <Text
            style={[
              styles.syncPillText,
              { color: online ? COLORS.emerald : COLORS.amber },
            ]}
          >
            {syncing
              ? 'Sync...'
              : isOfflineToken && online
                ? 'Re-Login'
                : `${online ? 'Live' : 'Offline'}${pendingCount > 0 ? ` · ${pendingCount}` : ''}`}
          </Text>
        </PressableScale>
      </View>

      {/* Main Content Area */}
      <ScreenEnterView screenKey={activeModule} style={styles.body}>
        {activeModule === 'home' && (
          <HomeScreen
            user={user}
            online={online}
            pendingCount={pendingCount}
            syncSettings={syncSettings}
            syncing={syncing}
            attendancePhase={attendancePhase}
            workingHoursStart={workingHours.start}
            workingHoursEnd={workingHours.end}
            onTriggerAttendancePrompt={(mode) => setAttModalMode(mode)}
            onSyncNow={() => triggerSync(false)}
            onToggleAutoSync={handleToggleAutoSync}
            onNavigate={navigateTo}
          />
        )}
        {activeModule === 'sales' && (
          <SalesScreen
            online={online}
            permissions={user.permissions}
            onQueueUpdated={refreshSyncMeta}
          />
        )}
        {activeModule === 'products' && (
          <ProductsScreen
            online={online}
            permissions={user.permissions}
            onQueueUpdated={refreshSyncMeta}
          />
        )}
        {activeModule === 'orders' && (
          <OrdersScreen
            online={online}
            permissions={user.permissions}
            preselectDealerId={preselectDealerId}
            onClearPreselect={() => setPreselectDealerId(null)}
            onQueueUpdated={refreshSyncMeta}
          />
        )}
        {activeModule === 'apps' && (
          <AppsLauncherScreen
            user={user}
            pendingCount={pendingCount}
            onOpenModule={navigateTo}
            onLogout={handleLogout}
          />
        )}
        {activeModule === 'purchases' && (
          <PurchasesScreen
            online={online}
            permissions={user.permissions}
            onQueueUpdated={refreshSyncMeta}
          />
        )}
        {activeModule === 'inventory' && (
          <InventoryScreen online={online} permissions={user.permissions} />
        )}
        {activeModule === 'dealers' && (
          <DealersScreen
            online={online}
            permissions={user.permissions}
            onNavigateToOrder={(id) => {
              setPreselectDealerId(id);
              navigateTo('orders');
            }}
            onQueueUpdated={refreshSyncMeta}
          />
        )}
        {activeModule === 'suppliers' && (
          <SuppliersScreen
            online={online}
            permissions={user.permissions}
            onQueueUpdated={refreshSyncMeta}
          />
        )}
        {activeModule === 'collections' && (
          <CollectionsScreen
            online={online}
            permissions={user.permissions}
            onQueueUpdated={refreshSyncMeta}
          />
        )}
        {activeModule === 'khata' && (
          <KhataScreen online={online} permissions={user.permissions} />
        )}
        {activeModule === 'quotations' && (
          <QuotationsScreen online={online} permissions={user.permissions} />
        )}
        {activeModule === 'challans' && (
          <DeliveryChallansScreen online={online} permissions={user.permissions} />
        )}
        {activeModule === 'deliveries' && (
          <DeliveriesScreen online={online} permissions={user.permissions} />
        )}
        {activeModule === 'visits' && (
          <VisitsScreen
            online={online}
            permissions={user.permissions}
            preselectedDealerId={preselectDealerId}
            onClearPreselect={() => setPreselectDealerId(null)}
            onQueueUpdated={refreshSyncMeta}
          />
        )}
        {activeModule === 'attendance' && (
          <AttendanceScreen
            user={user}
            onQueueUpdated={refreshSyncMeta}
            onAttendanceUpdated={() => refreshAttendanceGate(user, false)}
          />
        )}
        {activeModule === 'payroll' && <PayrollScreen user={user} online={online} />}
        {activeModule === 'expenses' && (
          <ExpensesScreen online={online} permissions={user.permissions} />
        )}
        {activeModule === 'accounts' && <AccountsScreen online={online} />}
        {activeModule === 'daybook' && <DayBookScreen online={online} />}
        {activeModule === 'reports' && (
          <ReportsScreen online={online} permissions={user.permissions} />
        )}
        {activeModule === 'staff' && (
          <StaffTrackingScreen
            online={online}
            permissions={user.permissions}
            initialTab="staff"
            onQueueUpdated={refreshSyncMeta}
          />
        )}
        {activeModule === 'tracking' && (
          <StaffTrackingScreen
            online={online}
            permissions={user.permissions}
            initialTab="tracking"
            onQueueUpdated={refreshSyncMeta}
          />
        )}
        {activeModule === 'notifications' && (
          <NotificationsScreen online={online} onNavigate={navigateTo} />
        )}
        {activeModule === 'settings' && (
          <SettingsSyncScreen
            user={user}
            online={online}
            syncSettings={syncSettings}
            syncing={syncing}
            onSyncNow={triggerSync}
            onToggleAutoSync={handleToggleAutoSync}
            onQueueUpdated={refreshSyncMeta}
            onLogout={handleLogout}
          />
        )}
      </ScreenEnterView>

      {attModalMode && (
        <AttendancePromptModal
          visible={!selfieCameraOpen}
          mode={attModalMode}
          staffName={user.fullName}
          workingHoursStart={workingHours.start}
          workingHoursEnd={workingHours.end}
          onCompleted={async (doneType) => {
            setAttModalMode(null);
            await refreshSyncMeta();
            await refreshAttendanceGate(user, false);
            setLottieSuccess({
              title: doneType === 'CHECK_IN' ? 'Duty Check-In Recorded' : 'Duty Check-Out Recorded',
              subtitle: `Saved for ${user.fullName}`,
            });
            if (doneType === 'CHECK_IN') {
              setActiveModule('home');
            }
          }}
          onOpenAttendanceTab={() => {
            if (attModalMode === 'CHECK_IN') checkInDismissedRef.current = true;
            setAttModalMode(null);
            navigateTo('attendance');
          }}
          onDismiss={() => {
            if (attModalMode === 'CHECK_IN') checkInDismissedRef.current = true;
            setAttModalMode(null);
          }}
        />
      )}

      <LottieSuccessBanner
        visible={lottieSuccess !== null}
        title={lottieSuccess?.title ?? ''}
        subtitle={lottieSuccess?.subtitle}
        onDone={() => setLottieSuccess(null)}
      />

      {updatePromptModal}

      {exitToast && (
        <View style={styles.toastWrap}>
          <Text style={styles.toastTxt}>Press Back again to exit D.G.Yard One</Text>
        </View>
      )}

      {/* Anchored Apple-Style Bottom Dock Cleared Above Android Nav Bar */}
      <View style={[styles.dockWrapper, { paddingBottom: getAndroidBottomInset() }]}>
        <View style={styles.dock}>
          {visibleDock.map((tab) => {
            const active =
              activeModule === tab.key || (tab.key === 'apps' && isSubModule);
            return (
              <PressableScale
                key={tab.key}
                onPress={() => navigateTo(tab.key)}
                style={[styles.dockItem, active && styles.dockItemActive]}
              >
                <Ionicons
                  name={active ? tab.activeIcon : tab.icon}
                  size={18}
                  color={active ? COLORS.primary : COLORS.muted}
                />
                <Text
                  numberOfLines={1}
                  style={[styles.dockLabel, active && styles.dockTextActive]}
                >
                  {tab.label}
                </Text>
              </PressableScale>
            );
          })}
        </View>
      </View>
    </View>
    <InAppSelfieCameraHost onOpenChange={setSelfieCameraOpen} />
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: COLORS.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    paddingHorizontal: 13,
    paddingBottom: 9,
    gap: 8,
  },
  headerLeft: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 9 },
  miniBrandImg: {
    width: 32,
    height: 32,
    borderRadius: 9,
  },
  companyAvatarBadge: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  companyAvatarTxt: {
    fontSize: 12,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 0.3,
  },
  backPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    backgroundColor: COLORS.primarySoft,
    borderRadius: RADIUS.pill,
    paddingLeft: 8,
    paddingRight: 11,
    paddingVertical: 5,
  },
  backPillTxt: { ...FONT.bold, color: COLORS.primary, fontSize: 11 },
  headerTitle: { ...FONT.bold, fontSize: 14.5, color: COLORS.text, letterSpacing: -0.25 },
  headerSub: { ...FONT.medium, fontSize: 10, color: COLORS.muted },
  syncPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  syncPillText: { ...FONT.bold, fontSize: 10 },
  bellBtn: {
    position: 'relative',
    width: 32,
    height: 32,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bellBtnActive: {
    borderColor: COLORS.primary,
    backgroundColor: COLORS.primarySoft,
  },
  bellBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 15,
    height: 15,
    borderRadius: 8,
    backgroundColor: COLORS.rose,
    paddingHorizontal: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bellBadgeTxt: { ...FONT.bold, color: '#FFFFFF', fontSize: 8.5 },
  body: { flex: 1 },
  toastWrap: {
    position: 'absolute',
    alignSelf: 'center',
    bottom: 120,
    backgroundColor: COLORS.dark,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 14,
    paddingVertical: 8,
    ...SHADOWS.floating,
  },
  toastTxt: { ...FONT.semibold, color: '#FFFFFF', fontSize: 11 },
  dockWrapper: {
    backgroundColor: COLORS.bg,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingHorizontal: 10,
    paddingTop: 6,
  },
  dock: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 4,
    gap: 3,
    ...SHADOWS.card,
  },
  dockItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
    borderRadius: 13,
  },
  dockItemActive: {
    backgroundColor: COLORS.primarySoft,
  },
  dockLabel: {
    ...FONT.semibold,
    marginTop: 2,
    fontSize: 9.5,
    color: COLORS.muted,
  },
  dockTextActive: {
    ...FONT.bold,
    color: COLORS.primary,
  },
  updateBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    padding: 20,
  },
  updateCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    padding: 20,
    ...SHADOWS.floating,
  },
  updateBadge: {
    alignSelf: 'flex-start',
    backgroundColor: COLORS.primarySoft,
    color: COLORS.primary,
    fontSize: 10,
    fontWeight: '800',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADIUS.pill,
  },
  updateTitle: {
    marginTop: 10,
    fontSize: 18,
    fontWeight: '800',
    color: COLORS.text,
  },
  updateSub: {
    marginTop: 6,
    fontSize: 13,
    color: COLORS.muted,
    lineHeight: 19,
  },
  updateBtns: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 18,
  },
  updateLaterBtn: {
    flex: 1,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    paddingVertical: 11,
    alignItems: 'center',
  },
  updateLaterTxt: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.muted,
  },
  updateNowBtn: {
    flex: 1,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.primary,
    paddingVertical: 11,
    alignItems: 'center',
  },
  updateNowTxt: {
    fontSize: 13,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  wakeupBanner: {
    position: 'absolute',
    alignSelf: 'center',
    zIndex: 99,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FCD34D',
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 7,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 6,
    elevation: 6,
  },
  wakeupTxt: {
    fontSize: 12,
    fontWeight: '700',
    color: '#78350F',
  },
});
