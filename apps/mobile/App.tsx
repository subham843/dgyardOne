import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  SafeAreaView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { PERMISSIONS, hasAnyPermission } from '@dgyard/shared';
import {
  clearStoredSession,
  getStoredSession,
  mobileApiFetch,
} from './src/lib/api';
import {
  getPendingQueueCount,
  getSyncSettings,
  setAutoSyncSetting,
} from './src/lib/offline-db';
import { runFullSync } from './src/lib/sync-engine';
import { COLORS } from './src/lib/theme';
import type { MobileSessionUser, SyncSettings } from './src/lib/types';
import { ActivityProfileScreen } from './src/screens/ActivityProfileScreen';
import { AttendanceScreen } from './src/screens/AttendanceScreen';
import { CollectionsScreen } from './src/screens/CollectionsScreen';
import { DealersScreen } from './src/screens/DealersScreen';
import { HomeScreen, type MobileTabKey } from './src/screens/HomeScreen';
import { LoginScreen } from './src/screens/LoginScreen';
import { OrdersScreen } from './src/screens/OrdersScreen';
import { SmartScanScreen } from './src/screens/SmartScanScreen';
import { VisitsScreen } from './src/screens/VisitsScreen';

export default function App() {
  const [booting, setBooting] = useState(true);
  const [user, setUser] = useState<MobileSessionUser | null>(null);
  const [activeTab, setActiveTab] = useState<MobileTabKey>('home');
  const [preselectDealerId, setPreselectDealerId] = useState<string | null>(null);

  const [online, setOnline] = useState(true);
  const [pendingCount, setPendingCount] = useState(0);
  const [syncSettings, setSyncSettings] = useState<SyncSettings>({
    autoSync: true,
    lastSyncAt: null,
  });
  const [syncing, setSyncing] = useState(false);
  const syncInFlight = useRef(false);

  const refreshSyncMeta = useCallback(async () => {
    const [cnt, settings] = await Promise.all([getPendingQueueCount(), getSyncSettings()]);
    setPendingCount(cnt);
    setSyncSettings(settings);
  }, []);

  const triggerSync = useCallback(
    async (retryFailed = false) => {
      if (!user || syncInFlight.current) return;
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
    [user, refreshSyncMeta],
  );

  useEffect(() => {
    void (async () => {
      try {
        const session = await getStoredSession();
        if (session.accessToken && session.user) {
          setUser(session.user);
        }
        await refreshSyncMeta();
      } finally {
        setBooting(false);
      }
    })();
  }, [refreshSyncMeta]);

  useEffect(() => {
    const unsub = NetInfo.addEventListener((state) => {
      const isUp = Boolean(state.isConnected && state.isInternetReachable !== false);
      setOnline(isUp);
    });
    return () => unsub();
  }, []);

  // Auto-sync whenever connectivity becomes true and autoSync is enabled
  useEffect(() => {
    if (online && syncSettings.autoSync && user) {
      void triggerSync(false);
    }
  }, [online, syncSettings.autoSync, user, triggerSync]);

  async function handleToggleAutoSync(enabled: boolean) {
    await setAutoSyncSetting(enabled);
    await refreshSyncMeta();
  }

  async function handleLogout() {
    try {
      const { refreshToken } = await getStoredSession();
      await mobileApiFetch('/auth/logout', {
        method: 'POST',
        body: JSON.stringify({ refreshToken: refreshToken ?? undefined }),
      });
    } catch {
      // Allow local sign-out even when offline
    }
    await clearStoredSession();
    setUser(null);
    setActiveTab('home');
  }

  const visibleTabs = useMemo(() => {
    const perms = user?.permissions ?? [];
    const list: Array<{ key: MobileTabKey; label: string }> = [
      { key: 'home', label: 'Home' },
    ];
    if (hasAnyPermission(perms, [PERMISSIONS.ORDERS_BOOK, PERMISSIONS.ORDERS_VIEW_OWN, PERMISSIONS.ORDERS_VIEW_ALL])) {
      list.push({ key: 'orders', label: 'Orders' });
    }
    if (hasAnyPermission(perms, [PERMISSIONS.DEALERS_VIEW, PERMISSIONS.DEALERS_VIEW_ASSIGNED])) {
      list.push({ key: 'dealers', label: 'Dealers' });
    }
    if (hasAnyPermission(perms, [PERMISSIONS.VISITS_SELF, PERMISSIONS.VISITS_VIEW_ALL])) {
      list.push({ key: 'visits', label: 'Visits' });
    }
    if (hasAnyPermission(perms, [PERMISSIONS.ATTENDANCE_SELF, PERMISSIONS.ATTENDANCE_VIEW_ALL])) {
      list.push({ key: 'attendance', label: 'Attend' });
    }
    if (hasAnyPermission(perms, [PERMISSIONS.COLLECTIONS_CREATE, PERMISSIONS.COLLECTIONS_VIEW])) {
      list.push({ key: 'collections', label: 'Collect' });
    }
    if (hasAnyPermission(perms, [PERMISSIONS.PRODUCTS_MANAGE, PERMISSIONS.PURCHASE_MANAGE])) {
      list.push({ key: 'smartScan', label: 'Scan' });
    }
    list.push({ key: 'more', label: 'Sync' });
    return list;
  }, [user]);

  if (booting) {
    return (
      <SafeAreaView style={styles.center}>
        <ActivityIndicator size="large" color={COLORS.primary} />
      </SafeAreaView>
    );
  }

  if (!user) {
    return (
      <SafeAreaView style={styles.root}>
        <StatusBar barStyle="dark-content" />
        <LoginScreen
          onLoggedIn={(u) => {
            setUser(u);
            void refreshSyncMeta();
          }}
        />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar barStyle="light-content" />
      <View style={styles.topBar}>
        <View>
          <Text style={styles.topBrand}>D.G.YARD ERP</Text>
          <Text style={styles.topSub}>{user.fullName}</Text>
        </View>
        <TouchableOpacity
          onPress={() => void triggerSync(false)}
          style={[
            styles.syncPill,
            { backgroundColor: online ? '#065f46' : '#92400e' },
          ]}
        >
          <Text style={styles.syncPillText}>
            {syncing
              ? 'Syncing...'
              : `${online ? 'Online' : 'Offline'}${pendingCount > 0 ? ` • ${pendingCount} Pending` : ''}`}
          </Text>
        </TouchableOpacity>
      </View>

      <View style={styles.body}>
        {activeTab === 'home' && (
          <HomeScreen
            user={user}
            online={online}
            pendingCount={pendingCount}
            syncSettings={syncSettings}
            syncing={syncing}
            onSyncNow={() => triggerSync(false)}
            onToggleAutoSync={handleToggleAutoSync}
            onNavigate={setActiveTab}
          />
        )}
        {activeTab === 'orders' && (
          <OrdersScreen
            preselectedDealerId={preselectDealerId}
            onClearPreselect={() => setPreselectDealerId(null)}
            onQueueUpdated={refreshSyncMeta}
          />
        )}
        {activeTab === 'dealers' && (
          <DealersScreen
            onQuickOrder={(id) => {
              setPreselectDealerId(id);
              setActiveTab('orders');
            }}
            onQuickCollect={(id) => {
              setPreselectDealerId(id);
              setActiveTab('collections');
            }}
            onQuickVisit={(id) => {
              setPreselectDealerId(id);
              setActiveTab('visits');
            }}
          />
        )}
        {activeTab === 'visits' && (
          <VisitsScreen
            preselectedDealerId={preselectDealerId}
            onClearPreselect={() => setPreselectDealerId(null)}
            onQueueUpdated={refreshSyncMeta}
          />
        )}
        {activeTab === 'attendance' && (
          <AttendanceScreen user={user} onQueueUpdated={refreshSyncMeta} />
        )}
        {activeTab === 'collections' && (
          <CollectionsScreen
            preselectedDealerId={preselectDealerId}
            onClearPreselect={() => setPreselectDealerId(null)}
            onQueueUpdated={refreshSyncMeta}
          />
        )}
        {activeTab === 'smartScan' && <SmartScanScreen />}
        {activeTab === 'more' && (
          <ActivityProfileScreen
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
      </View>

      <View style={styles.tabBar}>
        {visibleTabs.map((t) => {
          const active = activeTab === t.key;
          return (
            <TouchableOpacity
              key={t.key}
              onPress={() => setActiveTab(t.key)}
              style={styles.tabItem}
            >
              <Text style={[styles.tabText, active && styles.tabTextActive]}>
                {t.label}
                {t.key === 'more' && pendingCount > 0 ? ` (${pendingCount})` : ''}
              </Text>
              {active ? <View style={styles.tabIndicator} /> : null}
            </TouchableOpacity>
          );
        })}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: COLORS.bg },
  topBar: {
    backgroundColor: COLORS.dark,
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  topBrand: { color: '#ffffff', fontSize: 15, fontWeight: '800' },
  topSub: { color: '#cbd5e1', fontSize: 11 },
  syncPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  syncPillText: { color: '#ffffff', fontSize: 11, fontWeight: '700' },
  body: { flex: 1 },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: '#ffffff',
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 10,
    position: 'relative',
  },
  tabText: { fontSize: 11, fontWeight: '600', color: COLORS.muted },
  tabTextActive: { color: COLORS.primary, fontWeight: '800' },
  tabIndicator: {
    position: 'absolute',
    top: 0,
    width: '60%',
    height: 2,
    backgroundColor: COLORS.primary,
  },
});
