import React, { useCallback, useEffect, useState } from 'react';
import {
  FlatList,
  Linking,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { getCachedDealers } from '../lib/offline-db';
import { pullMastersToCache } from '../lib/sync-engine';
import { COLORS, commonStyles } from '../lib/theme';
import type { CachedDealer } from '../lib/types';

export function DealersScreen({
  onQuickOrder,
  onQuickCollect,
  onQuickVisit,
}: {
  onQuickOrder: (dealerId: string) => void;
  onQuickCollect: (dealerId: string) => void;
  onQuickVisit: (dealerId: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [dealers, setDealers] = useState<CachedDealer[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const loadLocal = useCallback(async (q = search) => {
    const rows = await getCachedDealers(q);
    setDealers(rows);
  }, [search]);

  useEffect(() => {
    void loadLocal(search);
  }, [search, loadLocal]);

  async function refreshFromCloud() {
    setRefreshing(true);
    try {
      await pullMastersToCache();
      await loadLocal(search);
    } catch {
      // Ignore if offline
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <View style={commonStyles.screen}>
      <View style={styles.searchBar}>
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search shop name, contact, or mobile..."
          style={[commonStyles.input, { flex: 1 }]}
        />
        <TouchableOpacity onPress={() => void refreshFromCloud()} style={commonStyles.outlineBtn}>
          <Text style={commonStyles.outlineBtnText}>{refreshing ? '...' : 'Refresh'}</Text>
        </TouchableOpacity>
      </View>

      <FlatList
        data={dealers}
        keyExtractor={(d) => d.id}
        contentContainerStyle={commonStyles.content}
        renderItem={({ item }) => (
          <View style={commonStyles.card}>
            <View style={styles.rowBetween}>
              <View style={{ flex: 1 }}>
                <Text style={styles.shop}>{item.shopName}</Text>
                <Text style={styles.meta}>
                  {item.name} • {item.mobile} {item.city ? `• ${item.city}` : ''}
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={styles.due}>₹{item.outstanding.toFixed(0)}</Text>
                <Text style={styles.dueLbl}>Outstanding</Text>
              </View>
            </View>

            <View style={styles.actions}>
              <TouchableOpacity
                onPress={() => void Linking.openURL(`tel:${item.mobile}`)}
                style={styles.pill}
              >
                <Text style={styles.pillText}>Call</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => onQuickOrder(item.id)} style={styles.pill}>
                <Text style={styles.pillText}>Order</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => onQuickCollect(item.id)} style={styles.pill}>
                <Text style={styles.pillText}>Collect</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => onQuickVisit(item.id)} style={styles.pill}>
                <Text style={styles.pillText}>Visit</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
        ListEmptyComponent={
          <View style={commonStyles.card}>
            <Text style={{ color: COLORS.muted, fontSize: 13 }}>
              No cached dealers found. Tap Refresh when online.
            </Text>
          </View>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  searchBar: {
    flexDirection: 'row',
    gap: 8,
    padding: 12,
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
  shop: { fontSize: 15, fontWeight: '700', color: COLORS.text },
  meta: { fontSize: 12, color: COLORS.muted, marginTop: 2 },
  due: { fontSize: 15, fontWeight: '800', color: COLORS.amber },
  dueLbl: { fontSize: 10, color: COLORS.muted },
  actions: { flexDirection: 'row', gap: 8, marginTop: 10, flexWrap: 'wrap' },
  pill: {
    backgroundColor: COLORS.primarySoft,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  pillText: { color: COLORS.primary, fontSize: 12, fontWeight: '700' },
});
