import React, { useMemo, useState } from 'react';
import {
  FlatList,
  Modal,
  Platform,
  SafeAreaView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { IosSearchBar } from './IosUi';
import { COLORS, RADIUS } from '../lib/theme';

export interface PickerItem {
  id: string;
  title: string;
  subtitle?: string;
  keywords?: string;
}

export function SearchPickerModal({
  visible,
  title,
  placeholder,
  items,
  keepOpen = false,
  selectedCounts,
  onSelect,
  onClose,
}: {
  visible: boolean;
  title: string;
  placeholder: string;
  items: PickerItem[];
  keepOpen?: boolean;
  selectedCounts?: Record<string, number>;
  onSelect: (item: PickerItem) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items.slice(0, 80);
    return items
      .filter((it) => {
        const hay = `${it.title} ${it.subtitle ?? ''} ${it.keywords ?? ''}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 80);
  }, [items, query]);

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={styles.container}>
        <View style={styles.header}>
          <Text style={styles.title}>{title}</Text>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
            <Text style={styles.closeText}>Done</Text>
          </TouchableOpacity>
        </View>
        <View style={styles.searchWrap}>
          <IosSearchBar value={query} onChangeText={setQuery} placeholder={placeholder} />
        </View>
        <FlatList
          data={filtered}
          keyExtractor={(it) => it.id}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: 14, gap: 8 }}
          renderItem={({ item }) => {
            const count = selectedCounts?.[item.id] ?? 0;
            return (
              <TouchableOpacity
                activeOpacity={0.78}
                onPress={() => {
                  if (!keepOpen) {
                    setQuery('');
                  }
                  onSelect(item);
                }}
                style={styles.row}
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowTitle}>{item.title}</Text>
                  {item.subtitle ? <Text style={styles.rowSub}>{item.subtitle}</Text> : null}
                </View>
                {count > 0 ? (
                  <View
                    style={{
                      backgroundColor: COLORS.emeraldSoft,
                      paddingHorizontal: 9,
                      paddingVertical: 4,
                      borderRadius: RADIUS.pill,
                    }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '800', color: COLORS.emerald }}>
                      ✓ {count} Added
                    </Text>
                  </View>
                ) : (
                  <Text style={styles.chevron}>{keepOpen ? '+ Add' : '›'}</Text>
                )}
              </TouchableOpacity>
            );
          }}
          ListEmptyComponent={
            <View style={styles.emptyBox}>
              <Text style={styles.empty}>No matching items found. Sync masters if offline.</Text>
            </View>
          }
        />
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.bg,
    paddingTop: Platform.OS === 'android' ? Math.max(StatusBar.currentHeight ?? 28, 24) : 0,
    paddingBottom: Platform.OS === 'android' ? 42 : 0,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    backgroundColor: COLORS.card,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  title: { fontSize: 17, fontWeight: '800', color: COLORS.text },
  closeBtn: {
    backgroundColor: COLORS.primarySoft,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  closeText: { fontSize: 12, fontWeight: '700', color: COLORS.primary },
  searchWrap: {
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 6,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 10,
  },
  rowTitle: { fontSize: 14, fontWeight: '700', color: COLORS.text },
  rowSub: { fontSize: 12, color: COLORS.muted, marginTop: 2 },
  chevron: { fontSize: 18, color: COLORS.mutedLight, fontWeight: '600' },
  emptyBox: { padding: 28, alignItems: 'center' },
  empty: { fontSize: 13, color: COLORS.muted, textAlign: 'center' },
});
