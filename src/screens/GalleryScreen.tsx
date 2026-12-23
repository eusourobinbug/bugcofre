import { Ionicons } from '@expo/vector-icons';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState, BackHandler, FlatList, StyleSheet, Switch, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { MediaTile } from '../components/MediaTile';
import { Notice } from '../components/Notice';
import { SecureButton } from '../components/SecureButton';
import {
  disableBiometrics,
  enableBiometrics,
  getBiometricAvailability,
  type BiometricAvailability,
} from '../services/biometric';
import { pickMedia } from '../services/mediaPicker';
import { deleteOriginals, findOriginalsInGallery, restoreToGallery, shareItems } from '../services/exportItems';
import { describeGalleryDelete, manageMediaStatus, openManageMediaSettings } from '../services/galleryDelete';
import { getRunnerState, subscribeRunner, type MoveState } from '../services/scanRunner';
import { getRecoveryStatus, rotateRecoveryKey, type RecoveryStatus } from '../services/security';
import { lockSession } from '../services/session';
import type { BackupProtection } from '../services/storage';
import { purgeThirdPartyCaches } from '../services/storage';
import { deleteItem, importAssets, listItems, onVaultChange, type ImportProgress, type VaultItem } from '../services/vault';
import { colors } from '../theme/colors';
import { radius, spacing, type } from '../theme/typography';
import { BrandFooter } from '../components/BrandFooter';

type Props = {
  backupProtection: BackupProtection;
  onOpen: (id: string) => void;
  onRecoveryKey: (key: string) => void;
  onScan: () => void;
};

const COLUMNS = 3;
const GAP = 4;
const EMPTY_TEXT = 'O quarto ainda está vazio... Que tal tirar a roupa e guardar seu primeiro segredo?';

function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}

export function GalleryScreen({ backupProtection, onOpen, onRecoveryKey, onScan }: Props) {
  const { width } = useWindowDimensions();
  const [items, setItems] = useState<VaultItem[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const [importing, setImporting] = useState(false);
  const [notice, setNotice] = useState<{ message: string; tone: 'error' | 'info' } | null>(null);
  const [bio, setBio] = useState<BiometricAvailability | null>(null);
  const [bioBusy, setBioBusy] = useState(false);
  const [recovery, setRecovery] = useState<RecoveryStatus | null>(null);
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const [move, setMove] = useState<MoveState>(getRunnerState().move);
  /** null = fora do modo de seleção. */
  const [selection, setSelection] = useState<Set<string> | null>(null);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [manageMedia, setManageMedia] = useState(manageMediaStatus());

  // Ao voltar das configurações do Android, atualiza o estado da permissão.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') setManageMedia(manageMediaStatus());
    });
    return () => sub.remove();
  }, []);

  function askManageMedia() {
    Alert.alert(
      'Acesso total à galeria',
      'O Android vai abrir a tela "Acesso a todos os arquivos". Ative para o AfterHours. Com isso o app consegue apagar os originais da galeria direto (o arquivo e o registro), depois da sua confirmação aqui no app. É uma permissão ampla: o AfterHours usa só para apagar o que você confirmar, e nada sai do aparelho. Dá para desativar quando quiser nas configurações.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Abrir configurações',
          onPress: async () => {
            const opened = await openManageMediaSettings();
            setManageMedia(manageMediaStatus());
            if (!opened) {
              setNotice({
                message: 'Não foi possível abrir as configurações. Procure "Acesso a todos os arquivos" em Configurações › Apps › Acesso especial.',
                tone: 'error',
              });
            }
          },
        },
      ],
    );
  }
  const moveSeq = useRef(getRunnerState().move.seq);

  const contentWidth = Math.min(width, 900) - spacing.md * 2;
  const tileSize = Math.floor((contentWidth - GAP * (COLUMNS - 1)) / COLUMNS);

  const refresh = useCallback(async () => {
    try {
      setItems(await listItems());
      setLoadError(false);
    } catch {
      setLoadError(true);
      setItems((prev) => prev ?? []);
    }
  }, []);

  useEffect(() => {
    refresh();
    getBiometricAvailability().then(setBio).catch(() => setBio(null));
    getRecoveryStatus().then(setRecovery).catch(() => setRecovery(null));
  }, [refresh]);

  // Itens guardados (pelo detector ou pela importação) aparecem na hora, um a um.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const off = onVaultChange(() => {
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        refresh();
      }, 250);
    });
    return () => {
      off();
      if (timer) clearTimeout(timer);
    };
  }, [refresh]);

  // Voltar do Android sai do modo de seleção.
  useEffect(() => {
    if (!selection) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (actionBusy === null) setSelection(null);
      return true;
    });
    return () => sub.remove();
  }, [selection, actionBusy]);

  // Movimentação do detector rodando em segundo plano: progresso e resultado aqui.
  useEffect(
    () =>
      subscribeRunner((s) => {
        setMove(s.move);
        if (!s.move.moving && s.move.seq !== moveSeq.current) {
          moveSeq.current = s.move.seq;
          if (s.move.result) setNotice(s.move.result);
          refresh();
        }
      }),
    [refresh],
  );

  async function generateRecoveryKey() {
    setRecoveryBusy(true);
    try {
      onRecoveryKey(await rotateRecoveryKey());
    } catch {
      setNotice({ message: 'Não foi possível gerar a chave de recuperação agora. Tente novamente.', tone: 'error' });
      setRecoveryBusy(false);
    }
  }

  function askNewRecoveryKey() {
    if (recoveryBusy) return;
    if (recovery !== 'ok') {
      generateRecoveryKey();
      return;
    }
    Alert.alert(
      'Gerar nova chave de recuperação?',
      'A chave anterior deixa de funcionar imediatamente. Você verá a nova uma única vez para anotar.',
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Gerar nova', onPress: generateRecoveryKey },
      ],
    );
  }

  async function addMedia() {
    if (importing || move.moving) return;
    setNotice(null);
    const picked = await pickMedia();
    if (picked.status === 'cancelled') return;
    if (picked.status === 'error') {
      purgeThirdPartyCaches();
      setNotice({ message: picked.message, tone: 'error' });
      return;
    }
    if (picked.accepted.length === 0) {
      purgeThirdPartyCaches();
      setNotice({ message: `Nenhum item aceito: ${picked.rejected.map((r) => r.reason).join('; ')}.`, tone: 'error' });
      return;
    }

    setImporting(true);
    setProgress({ index: 0, total: picked.accepted.length, fraction: 0, stage: 'encrypting' });
    try {
      const report = await importAssets(picked.accepted, setProgress);
      const failures = [...picked.rejected, ...report.failed];
      const parts: string[] = [];
      if (report.imported) parts.push(`${plural(report.imported, 'segredo guardado', 'segredos guardados')} e cifrado${report.imported === 1 ? '' : 's'}.`);
      if (failures.length) {
        const reasons = Array.from(new Set(failures.map((f) => f.reason))).join('; ');
        parts.push(`${plural(failures.length, 'item não foi importado', 'itens não foram importados')} (${reasons}).`);
      }
      if (report.aborted) parts.push('A importação foi interrompida; nada incompleto foi salvo.');
      if (parts.length) setNotice({ message: parts.join(' '), tone: failures.length || report.aborted ? 'error' : 'info' });
    } finally {
      setImporting(false);
      setProgress(null);
      await refresh();
    }
  }

  function toggleBiometrics(next: boolean) {
    if (!bio || bioBusy) return;
    if (!next) {
      Alert.alert('Desativar biometria?', 'Você passará a usar apenas o PIN para entrar.', [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Desativar',
          style: 'destructive',
          onPress: async () => {
            setBioBusy(true);
            await disableBiometrics();
            setBio(await getBiometricAvailability());
            setBioBusy(false);
          },
        },
      ]);
      return;
    }
    Alert.alert(
      `Ativar ${bio.label}?`,
      'A biometria é um atalho: o PIN continua sendo necessário se a biometria for cancelada, bloqueada ou alterada no aparelho. O sistema vai pedir sua confirmação.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Ativar',
          onPress: async () => {
            setBioBusy(true);
            const r = await enableBiometrics();
            if (!r.ok) setNotice({ message: r.message, tone: 'error' });
            setBio(await getBiometricAvailability());
            setBioBusy(false);
          },
        },
      ],
    );
  }

  const openItem = useCallback(
    (item: VaultItem) => {
      if (item.status === 'ok') {
        onOpen(item.id);
        return;
      }
      Alert.alert(
        'Item ilegível',
        'Este arquivo está danificado ou foi cifrado com outra chave e não pode ser aberto. Deseja removê-lo do cofre? Esta ação não pode ser desfeita.',
        [
          { text: 'Manter', style: 'cancel' },
          {
            text: 'Remover',
            style: 'destructive',
            onPress: () => {
              deleteItem(item.id);
              refresh();
            },
          },
        ],
      );
    },
    [onOpen, refresh],
  );

  const corruptCount = items?.filter((i) => i.status === 'corrupt').length ?? 0;
  const okIds = (items ?? []).filter((i) => i.status === 'ok').map((i) => i.id);
  const selecting = selection !== null;
  const blocked = importing || move.moving || actionBusy !== null;

  function startSelection(item: VaultItem) {
    if (blocked || item.status !== 'ok') return;
    setSelection(new Set([item.id]));
  }

  function toggleSelected(item: VaultItem) {
    if (item.status !== 'ok') return;
    setSelection((prev) => {
      const next = new Set(prev ?? []);
      if (next.has(item.id)) next.delete(item.id);
      else next.add(item.id);
      return next;
    });
  }

  const progressText = (verb: string) => (done: number, total: number) =>
    setActionBusy(total > 1 ? `${verb} ${Math.min(done + 1, total)} de ${total}…` : `${verb}…`);

  /** Confere quais originais ainda estão na galeria e oferece apagá-los. */
  async function cleanOriginals(ids: string[]) {
    if (blocked || ids.length === 0) return;
    setNotice(null);
    setActionBusy('Conferindo a galeria…');
    try {
      const r = await findOriginalsInGallery(ids, progressText('Conferindo'));
      if (r.denied) {
        setNotice({ message: 'Sem permissão de acesso à galeria, não dá para conferir os originais.', tone: 'error' });
        return;
      }
      const extra: string[] = [];
      if (r.different) extra.push(`${plural(r.different, 'item está', 'itens estão')} na galeria com conteúdo diferente da cópia do cofre e não ${r.different === 1 ? 'será apagado' : 'serão apagados'}.`);
      if (r.unknown) extra.push(`${plural(r.unknown, 'item não tem', 'itens não têm')} referência ao original (importado sem identificador).`);
      if (r.found.length === 0) {
        setNotice({ message: ['Nenhum original destes itens está na galeria.', ...extra].join(' '), tone: 'info' });
        return;
      }
      setActionBusy(null);
      Alert.alert(
        `Apagar ${plural(r.found.length, 'original', 'originais')} da galeria?`,
        `${plural(r.found.length, 'item ainda está', 'itens ainda estão')} na galeria do aparelho, idêntico${r.found.length === 1 ? '' : 's'} à cópia do cofre (que foi conferida e abre inteira). ` +
          'As cópias continuam no cofre. O sistema vai pedir a sua confirmação; os originais podem ficar na lixeira ("Apagados recentemente") ou em backups como o Google Fotos.' +
          (extra.length ? `\n\n${extra.join(' ')}` : ''),
        [
          { text: 'Cancelar', style: 'cancel' },
          {
            text: 'Apagar da galeria',
            style: 'destructive',
            onPress: async () => {
              setActionBusy(manageMedia === 'granted' ? 'Apagando da galeria…' : 'Aguardando a confirmação do sistema…');
              const del = await deleteOriginals(r.found.map((f) => f.assetId));
              setActionBusy(null);
              setSelection(null);
              setManageMedia(manageMediaStatus());
              const msg = describeGalleryDelete(del);
              setNotice({
                message: del.remaining === 0 ? `${msg} As cópias continuam no cofre.` : msg,
                tone: del.remaining === 0 ? 'info' : 'error',
              });
            },
          },
        ],
      );
    } catch {
      setNotice({ message: 'A conferência foi interrompida (o cofre trancou?). Nada foi apagado.', tone: 'error' });
    } finally {
      setActionBusy((b) => (b?.startsWith('Conferindo') ? null : b));
    }
  }

  function confirmRestore(ids: string[]) {
    if (blocked || ids.length === 0) return;
    Alert.alert(
      `Devolver ${plural(ids.length, 'item', 'itens')} à galeria?`,
      'Uma cópia sem proteção volta para a galeria do aparelho, visível para outros apps e para backups como o Google Fotos. Os itens continuam no cofre até você decidir.',
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Devolver', onPress: () => restore(ids) },
      ],
    );
  }

  async function restore(ids: string[]) {
    setNotice(null);
    setActionBusy('Devolvendo…');
    const r = await restoreToGallery(ids, progressText('Devolvendo')).catch(() => null);
    setActionBusy(null);
    if (!r) {
      setNotice({ message: 'Algo falhou ao devolver os itens à galeria.', tone: 'error' });
      return;
    }
    if (r.denied) {
      setNotice({ message: 'Sem permissão de acesso à galeria, não dá para devolver os itens.', tone: 'error' });
      return;
    }
    const parts = [`${plural(r.restored.length, 'item devolvido', 'itens devolvidos')} à galeria.`];
    if (r.failed) parts.push(`${r.failed} não puderam ser devolvidos.`);
    if (r.aborted) parts.push('O processo foi interrompido.');
    setNotice({ message: parts.join(' '), tone: r.failed || r.aborted ? 'error' : 'info' });
    setSelection(null);
    if (r.restored.length === 0) return;
    Alert.alert(
      'Remover do cofre também?',
      `${plural(r.restored.length, 'O item já está', 'Os itens já estão')} de volta na galeria. Quer apagar ${r.restored.length === 1 ? 'a cópia' : 'as cópias'} do cofre? Esta ação não pode ser desfeita.`,
      [
        { text: 'Manter no cofre', style: 'cancel' },
        {
          text: 'Remover do cofre',
          style: 'destructive',
          onPress: () => {
            r.restored.forEach(deleteItem);
            setNotice({ message: `${plural(r.restored.length, 'item devolvido', 'itens devolvidos')} à galeria e removido${r.restored.length === 1 ? '' : 's'} do cofre.`, tone: 'info' });
            refresh();
          },
        },
      ],
    );
  }

  function confirmShare(ids: string[]) {
    if (blocked || ids.length === 0) return;
    Alert.alert(
      ids.length === 1 ? 'Compartilhar com outro app?' : `Compartilhar ${ids.length} itens?`,
      'O app que você escolher recebe uma cópia sem a proteção do cofre e pode enviá-la para a internet. ' +
        (ids.length > 1 ? 'A folha de compartilhamento abre uma vez para cada item.' : ''),
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Compartilhar', onPress: () => share(ids) },
      ],
    );
  }

  async function share(ids: string[]) {
    setNotice(null);
    setActionBusy('Preparando…');
    try {
      await shareItems(ids, progressText('Preparando'));
      setSelection(null);
    } catch {
      setNotice({ message: 'Não foi possível abrir o compartilhamento neste aparelho.', tone: 'error' });
    } finally {
      setActionBusy(null);
    }
  }

  const selectedIds = selection ? okIds.filter((id) => selection.has(id)) : [];

  const header = (
    <View style={styles.headerBlock}>
      {backupProtection === 'unavailable' && (
        <Notice
          tone="info"
          message="A exclusão de backup do iOS não está ativa (módulo nativo ausente, por exemplo no Expo Go). Use um development build."
        />
      )}
      {bio?.available && (
        <View style={styles.settingRow}>
          <Ionicons name="finger-print" size={20} color={colors.champagne} />
          <Text style={[type.body, styles.flex]}>Desbloquear com {bio.label}</Text>
          <Switch
            value={bio.enabled}
            onValueChange={toggleBiometrics}
            disabled={bioBusy}
            trackColor={{ false: colors.line, true: colors.blue }}
            thumbColor={colors.ice}
            accessibilityLabel={`Desbloquear com ${bio.label}`}
            accessibilityState={{ checked: bio.enabled, disabled: bioBusy, busy: bioBusy }}
          />
        </View>
      )}
      {recovery && recovery !== 'ok' && (
        <Notice
          tone="info"
          message={
            recovery === 'none'
              ? 'Você ainda não tem uma chave de recuperação. Sem ela, esquecer o PIN significa perder o cofre.'
              : 'A última chave de recuperação gerada não foi confirmada como anotada. Gere uma nova para garantir.'
          }
        />
      )}
      {recovery && (
        <View style={styles.settingRow}>
          <Ionicons name="key-outline" size={20} color={colors.champagne} />
          <Text style={[type.body, styles.flex]}>Chave de recuperação</Text>
          <SecureButton
            label={recovery === 'ok' ? 'Gerar nova' : 'Gerar agora'}
            variant="ghost"
            onPress={askNewRecoveryKey}
            loading={recoveryBusy}
            accessibilityHint="Gera e mostra uma nova chave de recuperação; a anterior deixa de valer"
            style={styles.rowBtn}
          />
        </View>
      )}
      <View style={styles.settingRow}>
        <Ionicons name="scan-outline" size={20} color={colors.champagne} />
        <Text style={[type.body, styles.flex]}>Detector automático</Text>
        <SecureButton
          label="Analisar galeria"
          variant="ghost"
          onPress={onScan}
          disabled={importing || move.moving}
          accessibilityHint="Procura fotos sensuais na galeria, no próprio aparelho"
          style={styles.rowBtn}
        />
      </View>
      {okIds.length > 0 && !selecting && (
        <View style={styles.settingRow}>
          <Ionicons name="images-outline" size={20} color={colors.champagne} />
          <Text style={[type.body, styles.flex]}>Originais na galeria</Text>
          <SecureButton
            label="Conferir"
            variant="ghost"
            onPress={() => cleanOriginals(okIds)}
            disabled={blocked}
            accessibilityHint="Procura na galeria do aparelho os originais de itens já guardados e oferece apagá-los"
            style={styles.rowBtn}
          />
        </View>
      )}
      {manageMedia !== 'unsupported' && !selecting && (
        <View style={styles.settingRow}>
          <Ionicons name={manageMedia === 'granted' ? 'shield-checkmark-outline' : 'shield-outline'} size={20} color={colors.champagne} />
          <Text style={[type.body, styles.flex]}>Acesso total à galeria</Text>
          {manageMedia === 'granted' ? (
            <Text style={type.caption}>Ativada</Text>
          ) : (
            <SecureButton
              label="Ativar"
              variant="ghost"
              onPress={askManageMedia}
              style={styles.rowBtn}
              accessibilityHint="Abre a tela do Android Acesso a todos os arquivos"
            />
          )}
        </View>
      )}
      {okIds.length > 0 && !selecting && (
        <Text style={type.caption}>Segure uma foto para selecionar várias: devolver à galeria, compartilhar ou apagar originais.</Text>
      )}
      {selecting && (
        <View style={styles.selectBar}>
          <View style={styles.selectRow}>
            <Text style={[type.body, styles.flex]}>{plural(selectedIds.length, 'selecionado', 'selecionados')}</Text>
            <SecureButton
              label={selectedIds.length === okIds.length ? 'Nenhum' : 'Todos'}
              variant="ghost"
              onPress={() => setSelection(selectedIds.length === okIds.length ? new Set() : new Set(okIds))}
              disabled={actionBusy !== null}
              style={styles.rowBtn}
            />
            <SecureButton label="Cancelar" variant="ghost" onPress={() => setSelection(null)} disabled={actionBusy !== null} style={styles.rowBtn} />
          </View>
          <View style={styles.selectActions}>
            <SecureButton label="Devolver à galeria" icon="arrow-undo-outline" variant="ghost" onPress={() => confirmRestore(selectedIds)} disabled={blocked || selectedIds.length === 0} style={styles.rowBtn} />
            <SecureButton label="Compartilhar" icon="share-outline" variant="ghost" onPress={() => confirmShare(selectedIds)} disabled={blocked || selectedIds.length === 0} style={styles.rowBtn} />
            <SecureButton label="Apagar originais da galeria" icon="trash-outline" variant="ghost" onPress={() => cleanOriginals(selectedIds)} disabled={blocked || selectedIds.length === 0} style={styles.rowBtn} />
          </View>
        </View>
      )}
      {actionBusy && (
        <Text style={type.caption} accessibilityLiveRegion="polite">
          {actionBusy}
        </Text>
      )}
      {progress && (
        <View style={styles.progressBox} accessibilityRole="progressbar" accessibilityLiveRegion="polite"
          accessibilityValue={{ min: 0, max: 100, now: Math.round(progress.fraction * 100) }}>
          <Text style={type.caption}>
            {progress.stage === 'encrypting' ? 'Cifrando' : 'Verificando'} {progress.index + 1} de {progress.total}…
          </Text>
          <View style={styles.track}>
            <View style={[styles.bar, { width: `${Math.round(progress.fraction * 100)}%` }]} />
          </View>
        </View>
      )}
      {move.moving && (
        <View style={styles.progressBox} accessibilityRole="progressbar" accessibilityLiveRegion="polite"
          accessibilityValue={{ min: 0, max: 100, now: move.total ? Math.round((move.done / move.total) * 100) : 0 }}>
          <Text style={type.caption}>Guardando do detector: {move.label}</Text>
          <View style={styles.track}>
            <View style={[styles.bar, { width: `${move.total ? Math.round((move.done / move.total) * 100) : 0}%` }]} />
          </View>
        </View>
      )}
      {notice && <Notice message={notice.message} tone={notice.tone} />}
      {loadError && <Notice message="Não foi possível ler o cofre agora." />}
      {corruptCount > 0 && (
        <Notice message={`${plural(corruptCount, 'item não pôde', 'itens não puderam')} ser aberto${corruptCount === 1 ? '' : 's'} e aparece${corruptCount === 1 ? '' : 'm'} marcado${corruptCount === 1 ? '' : 's'}.`} />
      )}
    </View>
  );

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <View style={styles.topBar}>
        <Text style={[type.brand, styles.brand]} accessibilityRole="header" accessibilityLabel="AfterHours">
          After<Text style={styles.brandEm}>Hours</Text>
        </Text>
        <View style={styles.actions}>
          <SecureButton label="Trancar Agora" icon="lock-closed" variant="ghost" onPress={lockSession} style={styles.lockBtn} />
          <SecureButton
            label="Adicionar fotos ou vídeos"
            icon="add"
            variant="icon"
            hideLabel
            onPress={addMedia}
            loading={importing}
            disabled={move.moving}
            accessibilityHint="Abre o seletor do sistema"
          />
        </View>
      </View>

      <FlatList
        data={items ?? []}
        keyExtractor={(i) => i.id}
        numColumns={COLUMNS}
        key={`cols-${tileSize}`}
        extraData={selection}
        renderItem={({ item }) => (
          <MediaTile
            item={item}
            size={tileSize}
            onPress={selecting ? toggleSelected : openItem}
            onLongPress={selecting ? undefined : startSelection}
            selected={selecting ? selection.has(item.id) : undefined}
          />
        )}
        columnWrapperStyle={{ gap: GAP }}
        ItemSeparatorComponent={() => <View style={{ height: GAP }} />}
        ListHeaderComponent={header}
        ListFooterComponent={<BrandFooter appName="AfterHours" />}
        ListEmptyComponent={
          items ? (
            <View style={styles.empty}>
              <Ionicons name="lock-closed-outline" size={56} color={colors.champagne} accessibilityElementsHidden />
              <Text style={[type.subtitle, styles.emptyText]}>{EMPTY_TEXT}</Text>
            </View>
          ) : (
            <Text style={[type.caption, styles.emptyText]}>Abrindo o quarto…</Text>
          )
        }
        contentContainerStyle={[styles.list, { width: contentWidth + spacing.md * 2 }]}
        style={styles.flex}
        removeClippedSubviews
        initialNumToRender={18}
        windowSize={7}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.onyx },
  flex: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.hairline,
    gap: spacing.sm,
  },
  brand: { fontSize: 26, flexShrink: 1 },
  brandEm: { color: colors.red },
  actions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  lockBtn: { paddingHorizontal: spacing.md },
  list: { alignSelf: 'center', padding: spacing.md, paddingBottom: spacing.xl, flexGrow: 1 },
  headerBlock: { gap: spacing.sm, marginBottom: spacing.md },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 52,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.burgundy,
    borderWidth: 1,
    borderColor: colors.hairline,
  },
  rowBtn: { paddingHorizontal: spacing.md, minHeight: 40 },
  selectBar: {
    gap: spacing.sm,
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.burgundy,
    borderWidth: 1,
    borderColor: colors.blue,
  },
  selectRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingLeft: spacing.sm },
  selectActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  progressBox: { gap: spacing.xs },
  track: { height: 4, borderRadius: 2, backgroundColor: colors.burgundy, overflow: 'hidden' },
  bar: { height: 4, backgroundColor: colors.champagne },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, paddingVertical: spacing.xl * 2 },
  emptyText: { textAlign: 'center', maxWidth: 320, alignSelf: 'center' },
});
