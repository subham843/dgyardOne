import React, { useCallback, useEffect, useState } from 'react';
import {
  Image,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { EmptyNotice, StatusPill } from '../components/IosUi';
import { LottieLoader, PressableScale } from '../components/MotionMobile';
import { mobileApiFetch } from '../lib/api';
import { mapNotificationTargetToModule } from '../lib/push-notifications';
import { COLORS, RADIUS, commonStyles, formatShortDate } from '../lib/theme';
import type { MobileModuleKey } from '../lib/types';

interface NotificationRow {
  id: string;
  eventType: string;
  title: string;
  body: string;
  imageUrl?: string | null;
  targetScreen?: string | null;
  readAt: string | null;
  createdAt: string;
}

export function NotificationsScreen({
  online,
  onNavigate,
}: {
  online: boolean;
  onNavigate?: (tab: MobileModuleKey) => void;
}) {
  const [items, setItems] = useState<NotificationRow[]>([]);
  const [loading, setLoading] = useState(false);

  const loadNotifications = useCallback(async () => {
    if (!online) return;
    setLoading(true);
    try {
      const rows = await mobileApiFetch<NotificationRow[]>('/notifications');
      setItems(Array.isArray(rows) ? rows : []);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [online]);

  useEffect(() => {
    void loadNotifications();
  }, [loadNotifications]);

  async function markRead(id: string) {
    setItems((prev) =>
      prev.map((n) => (n.id === id ? { ...n, readAt: n.readAt ?? new Date().toISOString() } : n)),
    );
    try {
      await mobileApiFetch(`/notifications/${id}/read`, { method: 'PATCH' });
    } catch {
      // ignore
    }
  }

  async function markAllRead() {
    const now = new Date().toISOString();
    setItems((prev) => prev.map((n) => ({ ...n, readAt: n.readAt ?? now })));
    try {
      await mobileApiFetch('/notifications/mark-all-read', { method: 'POST' });
    } catch {
      // ignore
    }
  }

  return (
    <ScrollView
      style={commonStyles.screen}
      contentContainerStyle={commonStyles.content}
      refreshControl={
        <RefreshControl refreshing={loading} onRefresh={() => void loadNotifications()} />
      }
    >
      <View style={styles.topRow}>
        <Text style={styles.headerTxt}>Alerts &amp; Updates</Text>
        {online && items.some((n) => !n.readAt) && (
          <TouchableOpacity onPress={() => void markAllRead()} style={styles.markAllBtn}>
            <Text style={styles.markAllTxt}>Mark All Read</Text>
          </TouchableOpacity>
        )}
      </View>

      {loading && items.length === 0 ? (
        <View style={{ alignItems: 'center', paddingVertical: 28 }}>
          <LottieLoader size={46} />
        </View>
      ) : items.length === 0 ? (
        <EmptyNotice
          title="You're all caught up"
          subtitle={online ? 'No new alerts right now.' : 'Connect online to sync notifications.'}
        />
      ) : (
        items.map((n) => {
          const isRead = Boolean(n.readAt);
          return (
            <PressableScale
              key={n.id}
              onPress={() => {
                if (!isRead && online) void markRead(n.id);
                if (n.targetScreen && onNavigate) {
                  onNavigate(mapNotificationTargetToModule(n.targetScreen));
                }
              }}
              style={[commonStyles.card, !isRead && { borderColor: COLORS.primary }]}
            >
              <View style={styles.rowBetween}>
                <Text style={styles.title}>{n.title}</Text>
                <StatusPill label={isRead ? 'READ' : 'NEW'} tone={isRead ? 'slate' : 'indigo'} />
              </View>
              <Text style={styles.msg}>{n.body}</Text>
              {n.imageUrl ? (
                <Image
                  source={{ uri: n.imageUrl }}
                  style={styles.bannerImg}
                  resizeMode="cover"
                />
              ) : null}
              <View style={styles.rowBetween}>
                <Text style={styles.date}>{formatShortDate(n.createdAt)}</Text>
                {n.targetScreen ? (
                  <Text style={styles.openLink}>Open {n.targetScreen} ›</Text>
                ) : null}
              </View>
            </PressableScale>
          );
        })
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  headerTxt: { fontSize: 16, fontWeight: '800', color: COLORS.text },
  markAllBtn: {
    backgroundColor: COLORS.primarySoft,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  markAllTxt: { fontSize: 11, fontWeight: '700', color: COLORS.primary },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  title: { fontSize: 14, fontWeight: '700', color: COLORS.text, flex: 1 },
  msg: { fontSize: 12, color: COLORS.textSecondary, marginTop: 4, lineHeight: 17 },
  bannerImg: {
    width: '100%',
    aspectRatio: 2,
    borderRadius: 12,
    marginTop: 8,
    marginBottom: 4,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  date: { fontSize: 10, color: COLORS.muted, marginTop: 6 },
  openLink: { fontSize: 11, fontWeight: '700', color: COLORS.primary, marginTop: 6 },
});
