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
import { Ionicons } from '@expo/vector-icons';
import { IosSearchBar } from './IosUi';
import { PressableScale } from './MotionMobile';
import { COLORS, FONT, RADIUS } from '../lib/theme';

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
    <Modal visible={visible} animationType="fade" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={styles.container}>
        <View style={styles.header}>
          <Text numberOfLines={1} style={[styles.title, { flex: 1 }]}>
            {title}
          </Text>
          <View style={styles.headerActions}>
            {onAddNew ? (
              <PressableScale onPress={triggerAddNew} style={styles.addBtn}>
                <Ionicons name="add-circle-outline" size={13} color="#FFFFFF" />
                <Text style={styles.addBtnText}>{addNewLabel || 'New'}</Text>
              </PressableScale>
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
          contentContainerStyle={{ padding: 12, gap: 7 }}
          renderItem={({ item }) => {
            const count = selectedCounts?.[item.id] ?? 0;
            return (
              <PressableScale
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
                  <View style={styles.addedPill}>
                    <Ionicons name="checkmark-circle" size={13} color={COLORS.emerald} />
                    <Text style={styles.addedTxt}>{count}</Text>
                  </View>
                ) : (
                  <Ionicons
                    name={keepOpen ? 'add-circle-outline' : 'chevron-forward'}
                    size={keepOpen ? 18 : 15}
                    color={keepOpen ? COLORS.primary : COLORS.mutedLight}
                  />
                )}
              </PressableScale>
            );
          }}
          ListEmptyComponent={
            <View style={styles.emptyBox}>
              <Ionicons name="search-outline" size={24} color={COLORS.mutedLight} />
              <Text style={styles.empty}>No matching items found.</Text>
              {onAddNew ? (
                <PressableScale onPress={triggerAddNew} style={styles.emptyAddBtn}>
                  <Ionicons name="add-circle-outline" size={14} color="#FFFFFF" />
                  <Text style={styles.emptyAddTxt}>
                    {trimmedQuery
                      ? `${addNewLabel || '+ Add'} "${trimmedQuery}"`
                      : addNewLabel || '+ Add New'}
                  </Text>
                </PressableScale>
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
    paddingHorizontal: 14,
    paddingVertical: 12,
    backgroundColor: COLORS.card,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    gap: 8,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  title: { ...FONT.bold, fontSize: 15, color: COLORS.text },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.primary,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  addBtnText: { ...FONT.bold, fontSize: 11, color: '#FFFFFF' },
  closeBtn: {
    backgroundColor: COLORS.primarySoft,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  closeText: { ...FONT.bold, fontSize: 11, color: COLORS.primary },
  searchWrap: {
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 4,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 10,
  },
  rowTitle: { ...FONT.semibold, fontSize: 13, color: COLORS.text },
  rowSub: { ...FONT.regular, fontSize: 10.5, color: COLORS.muted, marginTop: 1 },
  addedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.emeraldSoft,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADIUS.pill,
  },
  addedTxt: { ...FONT.bold, fontSize: 10.5, color: COLORS.emerald },
  emptyBox: { padding: 26, alignItems: 'center', gap: 10 },
  empty: { ...FONT.medium, fontSize: 12, color: COLORS.muted, textAlign: 'center' },
  emptyAddBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.primary,
    borderRadius: RADIUS.md,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  emptyAddTxt: { ...FONT.bold, color: '#FFFFFF', fontSize: 12 },
});
