import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  suggestHsnForItem,
  type ExistingProductHsnRef,
  type HsnSuggestion,
} from '@dgyard/shared';
import { mobileApiFetch } from '../lib/api';
import { COLORS, FONT, RADIUS, commonStyles } from '../lib/theme';

interface HsnLookupFieldProps {
  label?: string;
  value: string;
  itemName: string;
  categoryName?: string | null;
  isService?: boolean;
  existingProducts?: readonly ExistingProductHsnRef[];
  placeholder?: string;
  onChangeValue: (code: string) => void;
  onSelectSuggestion: (suggestion: HsnSuggestion) => void;
}

export function HsnLookupField({
  label = 'HSN Code',
  value,
  itemName,
  categoryName = null,
  isService = false,
  existingProducts,
  placeholder = 'Search by item name or type HSN',
  onChangeValue,
  onSelectSuggestion,
}: HsnLookupFieldProps) {
  const [open, setOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const [remoteOptions, setRemoteOptions] = useState<HsnSuggestion[] | null>(null);
  const [pickedForQuery, setPickedForQuery] = useState('');
  const lastItemRef = useRef('');

  const trimmedItem = itemName.trim();
  const trimmedCode = value.trim();
  const searchKey = `${trimmedItem}|${categoryName ?? ''}|${isService ? '1' : '0'}`;

  const localOptions = useMemo(
    () =>
      suggestHsnForItem(trimmedItem, {
        categoryName,
        isService,
        hsnQuery: trimmedCode,
        existingProducts,
        limit: 8,
      }),
    [trimmedItem, categoryName, isService, trimmedCode, existingProducts],
  );

  const options = useMemo(() => {
    const map = new Map<string, HsnSuggestion>();
    for (const item of remoteOptions ?? []) {
      map.set(item.code, item);
    }
    for (const item of localOptions) {
      const prev = map.get(item.code);
      if (!prev || item.score > prev.score) {
        map.set(item.code, item);
      }
    }
    return Array.from(map.values())
      .sort((a, b) => b.score - a.score)
      .slice(0, 6);
  }, [localOptions, remoteOptions]);

  useEffect(() => {
    if (trimmedItem.length < 2 && trimmedCode.length < 2) {
      setSearching(false);
      setRemoteOptions(null);
      setOpen(false);
      return;
    }

    if (trimmedItem !== lastItemRef.current) {
      lastItemRef.current = trimmedItem;
      setPickedForQuery('');
    }

    let cancelled = false;
    setSearching(true);

    const timer = setTimeout(() => {
      const params = new URLSearchParams();
      if (trimmedItem) params.set('q', trimmedItem);
      if (trimmedCode) params.set('hsn', trimmedCode);
      if (categoryName) params.set('category', categoryName);
      if (isService) params.set('isService', 'true');

      void mobileApiFetch<HsnSuggestion[]>(`/masters/hsn/search?${params.toString()}`)
        .then((rows) => {
          if (cancelled) return;
          if (Array.isArray(rows)) {
            setRemoteOptions(rows);
            if (rows.length > 0 && pickedForQuery !== searchKey) {
              setOpen(true);
            }
          }
        })
        .catch(() => {
          if (!cancelled) {
            setRemoteOptions(null);
            if (localOptions.length > 0 && pickedForQuery !== searchKey) {
              setOpen(true);
            }
          }
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 260);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [trimmedItem, trimmedCode, categoryName, isService, searchKey, pickedForQuery, localOptions.length]);

  useEffect(() => {
    if (trimmedItem.length >= 2 && options.length > 0 && pickedForQuery !== searchKey && !trimmedCode) {
      setOpen(true);
    }
  }, [trimmedItem, searchKey, options.length, pickedForQuery, trimmedCode]);

  return (
    <View>
      <Text style={commonStyles.label}>{label}</Text>
      <View style={styles.inputWrap}>
        <TextInput
          value={value}
          onFocus={() => {
            if (options.length > 0) setOpen(true);
          }}
          onChangeText={(txt) => {
            onChangeValue(txt);
            setOpen(true);
          }}
          placeholder={searching ? 'Searching HSN...' : placeholder}
          placeholderTextColor={COLORS.mutedLight}
          style={[commonStyles.input, styles.inputPad]}
        />
        <View style={styles.rightAdornment}>
          {searching ? (
            <View style={styles.searchingBadge}>
              <ActivityIndicator size="small" color={COLORS.primary} />
              <Text style={styles.searchingTxt}>Searching</Text>
            </View>
          ) : options.length > 0 ? (
            <TouchableOpacity
              onPress={() => setOpen((v) => !v)}
              style={styles.countBadge}
              activeOpacity={0.75}
            >
              <Text style={styles.countTxt}>{options.length} HSN</Text>
              <Ionicons
                name={open ? 'chevron-up' : 'chevron-down'}
                size={12}
                color={COLORS.primary}
              />
            </TouchableOpacity>
          ) : null}
        </View>
      </View>

      {open && options.length > 0 ? (
        <View style={styles.dropdown}>
          <View style={styles.dropdownHead}>
            <Text style={styles.dropdownHeadTxt} numberOfLines={1}>
              {trimmedItem
                ? `HSN options for "${trimmedItem}"`
                : `Matching HSN options (${options.length})`}
            </Text>
            <TouchableOpacity
              onPress={() => {
                setPickedForQuery(searchKey);
                setOpen(false);
              }}
              hitSlop={{ top: 6, bottom: 6, left: 8, right: 8 }}
            >
              <Text style={styles.closeTxt}>Close</Text>
            </TouchableOpacity>
          </View>

          {options.map((opt) => {
            const active = trimmedCode === opt.code;
            return (
              <TouchableOpacity
                key={`${opt.source}-${opt.code}`}
                onPress={() => {
                  setPickedForQuery(searchKey);
                  setOpen(false);
                  onSelectSuggestion(opt);
                }}
                style={[styles.optionRow, active && styles.optionRowActive]}
                activeOpacity={0.75}
              >
                <View style={{ flex: 1 }}>
                  <View style={styles.codeLine}>
                    <Text style={styles.codeTxt}>{opt.code}</Text>
                    {opt.source === 'catalog' ? (
                      <View style={styles.catalogTag}>
                        <Text style={styles.catalogTagTxt}>Saved Item</Text>
                      </View>
                    ) : null}
                  </View>
                  <Text style={styles.descTxt} numberOfLines={2}>
                    {opt.description}
                  </Text>
                </View>
                <View style={styles.gstBadge}>
                  <Text style={styles.gstTxt}>{opt.gstPercent}% GST</Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  inputWrap: {
    position: 'relative',
    justifyContent: 'center',
  },
  inputPad: {
    paddingRight: 88,
  },
  rightAdornment: {
    position: 'absolute',
    right: 8,
    top: 0,
    bottom: 0,
    justifyContent: 'center',
    alignItems: 'flex-end',
  },
  searchingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.amberSoft,
    borderRadius: RADIUS.sm,
    paddingHorizontal: 7,
    paddingVertical: 4,
  },
  searchingTxt: {
    ...FONT.semibold,
    fontSize: 10,
    color: COLORS.amber,
  },
  countBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: COLORS.primarySoft,
    borderRadius: RADIUS.sm,
    paddingHorizontal: 7,
    paddingVertical: 4,
  },
  countTxt: {
    ...FONT.bold,
    fontSize: 10,
    color: COLORS.primary,
  },
  dropdown: {
    marginTop: 6,
    backgroundColor: '#FFFFFF',
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    overflow: 'hidden',
  },
  dropdownHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    backgroundColor: COLORS.bg,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  dropdownHeadTxt: {
    ...FONT.semibold,
    fontSize: 10.5,
    color: COLORS.muted,
    flex: 1,
  },
  closeTxt: {
    ...FONT.bold,
    fontSize: 10.5,
    color: COLORS.primary,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    backgroundColor: '#FFFFFF',
  },
  optionRowActive: {
    backgroundColor: COLORS.primarySoft,
  },
  codeLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  codeTxt: {
    ...FONT.extrabold,
    fontSize: 12.5,
    color: COLORS.primary,
  },
  catalogTag: {
    backgroundColor: '#E8F2FF',
    borderRadius: RADIUS.sm,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  catalogTagTxt: {
    ...FONT.bold,
    fontSize: 9,
    color: '#1D4ED8',
  },
  descTxt: {
    ...FONT.regular,
    fontSize: 11,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  gstBadge: {
    backgroundColor: COLORS.cardMuted,
    borderRadius: RADIUS.sm,
    paddingHorizontal: 7,
    paddingVertical: 4,
  },
  gstTxt: {
    ...FONT.bold,
    fontSize: 10.5,
    color: COLORS.text,
  },
});
