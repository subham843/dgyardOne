import React, { useMemo, useState } from 'react';
import {
  FlatList,
  Modal,
  Platform,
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
  addNewLabel,
  onAddNew,
  onSelect,
  onClose,
}: {
  visible: boolean;
  title: string;
  placeholder: string;
  items: PickerItem[];
  keepOpen?: boolean;
  selectedCounts?: Record<string, number>;
  addNewLabel?: string;
  onAddNew?: (initialQuery: string) => void;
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

  const trimmedQuery = query.trim();

  function triggerAddNew() {
    if (!onAddNew) return;
    const typed = trimmedQuery;
    setQuery('');
    onAddNew(typed);
  }

  return (
    <Modal visible={visible} animationType="none" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={styles.container}>
        <View style={styles.header}>
          <Text numberOfLines={1} style={[styles.title, { flex: 1 }]}>
            {title}
          </Text>
          <View style={styles.headerActions}>
            {onAddNew ? (
              <TouchableOpacity onPress={triggerAddNew} style={styles.addBtn}>
                <Text style={styles.addBtnText}>{addNewLabel || '+ New'}</Text>
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <Text style={styles.closeText}>Done</Text>
            </TouchableOpacity>
          </View>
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
              <Text style={styles.empty}>No matching items found.</Text>
              {onAddNew ? (
                <TouchableOpacity onPress={triggerAddNew} style={styles.emptyAddBtn}>
                  <Text style={styles.emptyAddTxt}>
                    {trimmedQuery
                      ? `${addNewLabel || '+ Add'} "${trimmedQuery}"`
                      : addNewLabel || '+ Add New'}
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>
          }
        />
      </View>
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
    gap: 8,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: { fontSize: 16, fontWeight: '800', color: COLORS.text },
  addBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  addBtnText: { fontSize: 12, fontWeight: '700', color: '#FFFFFF' },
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
  emptyBox: { padding: 28, alignItems: 'center', gap: 12 },
  empty: { fontSize: 13, color: COLORS.muted, textAlign: 'center' },
  emptyAddBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: RADIUS.md,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  emptyAddTxt: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
});
