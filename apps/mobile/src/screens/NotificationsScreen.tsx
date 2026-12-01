import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { EmptyNotice, StatusPill } from '../components/IosUi';
import { mobileApiFetch } from '../lib/api';
import { COLORS, RADIUS, commonStyles, formatShortDate } from '../lib/theme';

interface NotificationRow {
  id: string;
  title: string;
  message: string;
  type: string;
  isRead: boolean;
  createdAt: string;
}

export function NotificationsScreen({ online }: { online: boolean }) {
  const [items, setItems] = useState<NotificationRow[]>([]);
  const [loading, setLoading] = useState(false);

  const loadNotifications = useCallback(async () => {
    if (!online) return;
    setLoading(true);
    try {
      const rows = await mobileApiFetch<NotificationRow[]>('/notifications');
      setItems(rows);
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
    try {
      await mobileApiFetch(`/notifications/${id}/read`, { method: 'PATCH' });
      setItems((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
    } catch {
      // ignore
    }
  }

  async function markAllRead() {
    try {
      await mobileApiFetch('/notifications/mark-all-read', { method: 'POST' });
      setItems((prev) => prev.map((n) => ({ ...n, isRead: true })));
    } catch {
      // ignore
    }
  }

  return (
    <ScrollView style={commonStyles.screen} contentContainerStyle={commonStyles.content}>
      <View style={styles.topRow}>
        <Text style={styles.headerTxt}>Alerts &amp; Updates</Text>
        {online && items.some((n) => !n.isRead) && (
          <TouchableOpacity onPress={() => void markAllRead()} style={styles.markAllBtn}>
            <Text style={styles.markAllTxt}>Mark All Read</Text>
          </TouchableOpacity>
        )}
      </View>

      {loading ? (
        <ActivityIndicator color={COLORS.primary} />
      ) : items.length === 0 ? (
        <EmptyNotice
          title="You're all caught up"
          subtitle={online ? 'No new alerts right now.' : 'Connect online to sync notifications.'}
        />
      ) : (
        items.map((n) => (
          <TouchableOpacity
            key={n.id}
            activeOpacity={0.85}
            onPress={() => {
              if (!n.isRead && online) void markRead(n.id);
            }}
            style={[commonStyles.card, !n.isRead && { borderColor: COLORS.primary }]}
          >
            <View style={styles.rowBetween}>
              <Text style={styles.title}>{n.title}</Text>
              <StatusPill label={n.isRead ? 'READ' : 'NEW'} tone={n.isRead ? 'slate' : 'indigo'} />
            </View>
            <Text style={styles.msg}>{n.message}</Text>
            <Text style={styles.date}>{formatShortDate(n.createdAt)}</Text>
          </TouchableOpacity>
        ))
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
  date: { fontSize: 10, color: COLORS.muted, marginTop: 6 },
});
