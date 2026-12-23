import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { memo, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { VaultItem } from '../services/vault';
import { loadThumbnail } from '../services/vault';
import { colors } from '../theme/colors';
import { fonts, spacing } from '../theme/typography';

type Props = {
  item: VaultItem;
  size: number;
  onPress: (item: VaultItem) => void;
  onLongPress?: (item: VaultItem) => void;
  /** undefined = fora do modo de seleção. */
  selected?: boolean;
};

function formatDuration(ms: number | null): string | null {
  if (!ms) return null;
  const total = Math.round(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export const MediaTile = memo(function MediaTile({ item, size, onPress, onLongPress, selected }: Props) {
  const [thumb, setThumb] = useState<string | null>(null);
  const [thumbFailed, setThumbFailed] = useState(false);

  const ok = item.status === 'ok';
  const isVideo = ok && item.meta.kind === 'video';

  useEffect(() => {
    let alive = true;
    if (ok && item.meta.hasThumb) {
      loadThumbnail(item.id)
        .then((uri) => alive && setThumb(uri))
        .catch(() => alive && setThumbFailed(true));
    }
    return () => {
      alive = false;
    };
  }, [item, ok]);

  const label = !ok ? 'Item ilegível' : isVideo ? 'Vídeo' : 'Foto';
  const duration = isVideo ? formatDuration(item.meta.durationMs) : null;

  return (
    <Pressable
      onPress={() => onPress(item)}
      onLongPress={onLongPress ? () => onLongPress(item) : undefined}
      accessibilityRole={selected === undefined ? (ok ? 'imagebutton' : 'button') : 'checkbox'}
      accessibilityState={selected === undefined ? undefined : { checked: selected }}
      accessibilityLabel={duration ? `${label}, ${duration}` : label}
      accessibilityHint={selected !== undefined ? 'Marca ou desmarca' : ok ? 'Abre em tela cheia; segure para selecionar vários' : 'Mostra opções para este item'}
      style={({ pressed }) => [styles.tile, { width: size, height: size }, pressed && styles.pressed]}
    >
      {thumb ? (
        <Image source={{ uri: thumb }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="none" transition={120} />
      ) : (
        <View style={styles.placeholder}>
          <Ionicons
            name={!ok || thumbFailed ? 'alert-circle-outline' : isVideo ? 'film-outline' : 'image-outline'}
            size={28}
            color={!ok || thumbFailed ? colors.crimson : colors.slate}
          />
        </View>
      )}
      {isVideo && (
        <View style={styles.videoBadge} pointerEvents="none">
          <Ionicons name="play" size={14} color={colors.ice} />
          {duration && <Text style={styles.duration}>{duration}</Text>}
        </View>
      )}
      {selected !== undefined && (
        <View style={[styles.check, selected && styles.checkOn]} pointerEvents="none">
          <Ionicons name={selected ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={colors.ice} />
        </View>
      )}
    </Pressable>
  );
});

const styles = StyleSheet.create({
  tile: {
    backgroundColor: colors.burgundyDeep,
    borderRadius: 6,
    overflow: 'hidden',
  },
  pressed: { opacity: 0.75 },
  placeholder: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  videoBadge: {
    position: 'absolute',
    left: spacing.xs,
    bottom: spacing.xs,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: 'rgba(7, 9, 15, 0.72)',
  },
  duration: { color: colors.ice, fontSize: 11, fontFamily: fonts.mono },
  check: { position: 'absolute', top: 6, right: 6, borderRadius: 12, backgroundColor: 'rgba(0,0,0,0.45)' },
  checkOn: { backgroundColor: colors.blue },
});
