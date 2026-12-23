import { Image } from 'expo-image';
import { VideoView, useVideoPlayer } from 'expo-video';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Notice } from '../components/Notice';
import { SecureButton } from '../components/SecureButton';
import type { ItemMeta } from '../services/cryptoFile';
import { restoreToGallery, shareItems } from '../services/exportItems';
import { removeOriginal } from '../services/originals';
import { lockSession } from '../services/session';
import { deleteItem, getItemMeta, openForViewing, releaseViewable, type Viewable } from '../services/vault';
import { colors } from '../theme/colors';
import { spacing, type } from '../theme/typography';

type Props = { id: string; onBack: () => void };

function VideoPane({ uri }: { uri: string }) {
  const player = useVideoPlayer({ uri }, (p) => {
    p.loop = false;
    p.staysActiveInBackground = false;
    p.showNowPlayingNotification = false;
    p.allowsExternalPlayback = false;
  });
  return (
    <VideoView
      player={player}
      style={styles.media}
      contentFit="contain"
      nativeControls
      allowsPictureInPicture={false}
      startsPictureInPictureAutomatically={false}
      // No Android a tela cheia nativa abre outra Activity, fora do FLAG_SECURE.
      fullscreenOptions={{ enable: false }}
      accessibilityLabel="Vídeo do cofre"
    />
  );
}

export function ViewerScreen({ id, onBack }: Props) {
  const [meta, setMeta] = useState<ItemMeta | null>(null);
  const [viewable, setViewable] = useState<Viewable | null>(null);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [stage, setStage] = useState<string | null>(null);
  const [result, setResult] = useState<{ message: string; tone: 'error' | 'info' } | null>(null);
  const current = useRef<Viewable | null>(null);

  useEffect(() => {
    let alive = true;
    getItemMeta(id).then((m) => alive && setMeta(m));
    openForViewing(id, (f) => alive && setProgress(f))
      .then((v) => {
        if (!alive) {
          releaseViewable(v);
          return;
        }
        current.current = v;
        setViewable(v);
      })
      .catch(() => alive && setError('Não foi possível abrir este item. Ele pode estar danificado.'));
    return () => {
      alive = false;
      // Solta o vídeo decifrado ao sair da tela (o player é liberado pelo hook).
      releaseViewable(current.current);
      current.current = null;
    };
  }, [id]);

  function confirmDelete() {
    Alert.alert('Excluir do cofre?', 'A cópia cifrada será apagada deste aparelho. Esta ação não pode ser desfeita.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Excluir',
        style: 'destructive',
        onPress: () => {
          releaseViewable(current.current);
          current.current = null;
          setViewable(null);
          deleteItem(id);
          onBack();
        },
      },
    ]);
  }

  function confirmRemoveOriginal() {
    Alert.alert(
      'Remover o original da galeria?',
      'Antes de apagar, o AfterHours confere que a cópia do cofre está íntegra e é idêntica ao original. O sistema vai pedir acesso à galeria e mostrar o próprio diálogo de exclusão. O original pode continuar na lixeira ("Apagados recentemente") ou em backups como iCloud e Google Fotos.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Continuar',
          style: 'destructive',
          onPress: async () => {
            setResult(null);
            setStage('Verificando…');
            const r = await removeOriginal(id, setStage);
            setStage(null);
            setResult(
              r.status === 'deleted'
                ? { message: 'Original removido da galeria. A cópia cifrada continua no cofre.', tone: 'info' }
                : { message: r.message, tone: 'error' },
            );
          },
        },
      ],
    );
  }

  function confirmRestore() {
    Alert.alert(
      'Devolver à galeria?',
      'Uma cópia sem proteção volta para a galeria do aparelho, visível para outros apps e backups. O item continua no cofre.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Devolver',
          onPress: async () => {
            setResult(null);
            setStage('Devolvendo à galeria…');
            const r = await restoreToGallery([id], () => undefined).catch(() => null);
            setStage(null);
            if (!r || r.denied || r.restored.length === 0) {
              setResult({
                message: r?.denied ? 'Sem permissão de acesso à galeria.' : 'Não foi possível devolver o item à galeria.',
                tone: 'error',
              });
              return;
            }
            Alert.alert('Devolvido à galeria', 'Quer remover a cópia do cofre também? Esta ação não pode ser desfeita.', [
              { text: 'Manter no cofre', style: 'cancel', onPress: () => setResult({ message: 'Item devolvido à galeria. A cópia continua no cofre.', tone: 'info' }) },
              {
                text: 'Remover do cofre',
                style: 'destructive',
                onPress: () => {
                  releaseViewable(current.current);
                  current.current = null;
                  setViewable(null);
                  deleteItem(id);
                  onBack();
                },
              },
            ]);
          },
        },
      ],
    );
  }

  function confirmShare() {
    Alert.alert(
      'Compartilhar com outro app?',
      'O app que você escolher recebe uma cópia sem a proteção do cofre e pode enviá-la para a internet.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Compartilhar',
          onPress: async () => {
            setResult(null);
            setStage('Preparando…');
            try {
              await shareItems([id], () => undefined);
            } catch {
              setResult({ message: 'Não foi possível abrir o compartilhamento neste aparelho.', tone: 'error' });
            } finally {
              setStage(null);
            }
          },
        },
      ],
    );
  }

  const busy = stage !== null;

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.topBar}>
        <SecureButton label="Voltar" icon="chevron-back" variant="ghost" onPress={onBack} disabled={busy} />
        <SecureButton label="Trancar Agora" icon="lock-closed" variant="ghost" onPress={lockSession} />
      </View>

      <View style={styles.stage}>
        {error ? (
          <Notice message={error} />
        ) : !viewable ? (
          <View style={styles.loading} accessibilityLiveRegion="polite">
            <ActivityIndicator color={colors.champagne} />
            <Text style={type.caption}>
              Decifrando{meta?.kind === 'video' && progress > 0 ? ` ${Math.round(progress * 100)}%` : '…'}
            </Text>
          </View>
        ) : viewable.kind === 'video' ? (
          <VideoPane uri={viewable.uri} />
        ) : (
          <Image
            source={{ uri: viewable.uri }}
            style={styles.media}
            contentFit="contain"
            cachePolicy="none"
            accessibilityLabel="Foto do cofre"
          />
        )}
      </View>

      <ScrollView style={styles.footerScroll} contentContainerStyle={styles.footer}>
        {stage && <Text style={type.caption} accessibilityLiveRegion="polite">{stage}</Text>}
        {result && <Notice message={result.message} tone={result.tone} />}
        <View style={styles.footerActions}>
          <SecureButton label="Devolver à galeria" icon="arrow-undo-outline" variant="ghost" onPress={confirmRestore} disabled={busy || !meta} />
          <SecureButton label="Compartilhar" icon="share-outline" variant="ghost" onPress={confirmShare} disabled={busy || !meta} />
          {meta?.sourceAssetId ? (
            <SecureButton
              label="Remover original"
              icon="images-outline"
              variant="ghost"
              onPress={confirmRemoveOriginal}
              loading={busy}
              accessibilityHint="Verifica a cópia e pede confirmação do sistema para apagar o original da galeria"
            />
          ) : null}
          <SecureButton label="Excluir do cofre" icon="trash-outline" variant="danger" onPress={confirmDelete} disabled={busy} />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.onyx },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  stage: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.sm },
  media: { width: '100%', height: '100%' },
  loading: { alignItems: 'center', gap: spacing.sm },
  footerScroll: { flexGrow: 0, maxHeight: 220 },
  footer: { padding: spacing.md, gap: spacing.sm },
  footerActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, justifyContent: 'center' },
});
