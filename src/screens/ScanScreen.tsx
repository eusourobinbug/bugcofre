import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useEffect, useRef, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Notice } from '../components/Notice';
import { SecureButton } from '../components/SecureButton';
import { requestGalleryAccess, type ScanHit, type ScanMedia, type ScanProgress } from '../services/galleryScan';
import {
  getRunnerState,
  pauseScan,
  resetRunner,
  startMove,
  startScan,
  subscribeRunner,
  type RunnerState,
} from '../services/scanRunner';
import { clearCheckpoint, loadCheckpoint, type ScanCheckpoint } from '../services/scanState';
import { LEVELS, getSensitivity, type SensitivityLevel } from '../services/sensitivity';
import { colors } from '../theme/colors';
import { fonts, radius, spacing, type } from '../theme/typography';

type Props = { onBack: () => void; onChangeLevel: () => void };

// paused = parada no meio (pelo usuário), com ponto de retomada; review = terminou.
type Phase = 'loading' | 'idle' | 'scanning' | 'paused' | 'review' | 'moving';

const COLUMNS = 3;
const GAP = 4;

const MEDIA_OPTIONS: { value: ScanMedia; label: string }[] = [
  { value: 'photos', label: 'Fotos' },
  { value: 'videos', label: 'Vídeos' },
  { value: 'all', label: 'Fotos e vídeos' },
];
const MEDIA_NOUN: Record<ScanMedia, string> = { photos: 'fotos', videos: 'vídeos', all: 'itens' };

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function ScanScreen({ onBack, onChangeLevel }: Props) {
  const { width } = useWindowDimensions();
  const [level, setLevel] = useState<SensitivityLevel | null>(null);
  const [media, setMedia] = useState<ScanMedia>('photos');
  /** Tipo de mídia da análise mostrada (pode diferir da escolha para a próxima). */
  const [shownMedia, setShownMedia] = useState<ScanMedia>('photos');
  const [phase, setPhase] = useState<Phase>('loading');
  const [progress, setProgress] = useState<ScanProgress | null>(null);
  const [hits, setHits] = useState<ScanHit[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [notice, setNotice] = useState<{ message: string; tone: 'error' | 'info' } | null>(null);
  const [moveStage, setMoveStage] = useState<string | null>(null);
  const mounted = useRef(true);
  const known = useRef<Set<string>>(new Set());
  const wasRunning = useRef(false);
  const moveSeq = useRef(getRunnerState().move.seq);

  /** Mostra uma lista de suspeitas; as novas entram marcadas (o usuário pode desmarcar). */
  function showHits(list: ScanHit[]) {
    setHits(list);
    const fresh = list.filter((h) => !known.current.has(h.assetId)).map((h) => h.assetId);
    if (fresh.length) {
      fresh.forEach((id) => known.current.add(id));
      setSelected((prev) => {
        const next = new Set(prev);
        fresh.forEach((id) => next.add(id));
        return next;
      });
    }
  }

  function summaryNotice(s: RunnerState) {
    if (s.error) {
      setNotice({
        message:
          s.error === 'model' ? 'O modelo de detecção não é compatível com este aparelho.' : 'Não foi possível iniciar o detector neste aparelho.',
        tone: 'error',
      });
      return;
    }
    if (!s.summary) return;
    const noun = MEDIA_NOUN[s.media ?? 'photos'];
    const parts = [`${s.summary.scanned} de ${s.summary.total} ${noun} analisados`];
    if (s.summary.stopped === 'cancelled') parts.push('análise pausada');
    if (s.summary.skipped) parts.push(`${s.summary.skipped} não puderam ser lidos`);
    setNotice({ message: `${parts.join(', ')}.`, tone: 'info' });
  }

  // Acompanha a análise, que roda fora da tela (e continua com o cofre trancado).
  useEffect(() => {
    const apply = (s: RunnerState) => {
      if (!mounted.current) return;
      if (s.move.moving) {
        setPhase('moving');
        setMoveStage(s.move.label);
        return;
      }
      if (s.move.seq !== moveSeq.current) {
        moveSeq.current = s.move.seq;
        setMoveStage(null);
        setHits(s.hits);
        setSelected(new Set());
        if (s.move.result) setNotice(s.move.result);
        setPhase(s.move.after);
        return;
      }
      if (s.running) {
        wasRunning.current = true;
        setPhase('scanning');
        if (s.media) setShownMedia(s.media);
        setProgress(s.progress);
        showHits(s.hits);
        return;
      }
      if (wasRunning.current) {
        wasRunning.current = false;
        showHits(s.hits);
        summaryNotice(s);
        setPhase(s.error ? (s.hits.length ? 'paused' : 'idle') : s.summary?.stopped === 'cancelled' ? 'paused' : 'review');
      }
    };
    return subscribeRunner(apply);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Ao abrir: mostra a análise em andamento, ou a anterior, ou retoma uma que o
  // encerramento do app interrompeu.
  useEffect(() => {
    (async () => {
      const lvl = await getSensitivity().catch(() => null);
      if (!mounted.current) return;
      setLevel(lvl);
      const rs = getRunnerState();
      if (rs.move.moving) {
        setPhase('moving');
        setMoveStage(rs.move.label);
        showHits(rs.hits);
        return;
      }
      if (rs.running) {
        wasRunning.current = true;
        setPhase('scanning');
        if (rs.media) {
          setShownMedia(rs.media);
          setMedia(rs.media);
        }
        setProgress(rs.progress);
        showHits(rs.hits);
        return;
      }
      const cp = lvl ? await loadCheckpoint().catch(() => null) : null;
      if (!mounted.current) return;
      if (!lvl || !cp) {
        setPhase('idle');
        return;
      }
      if (cp.level !== lvl) {
        clearCheckpoint();
        resetRunner();
        setNotice({ message: 'O rigor mudou desde a última análise, então ela foi descartada.', tone: 'info' });
        setPhase('idle');
        return;
      }
      setMedia(cp.media);
      setShownMedia(cp.media);
      showHits(cp.hits);
      setProgress({ scanned: cp.scanned, total: cp.total, hits: cp.hits.length, skipped: cp.skipped });
      if (rs.summary && rs.level === lvl) summaryNotice(rs);
      if (cp.phase === 'running') {
        setNotice({
          message: `Continuando de onde parou (${cp.scanned} de ${cp.total} ${MEDIA_NOUN[cp.media]} já analisados).`,
          tone: 'info',
        });
        run(lvl, cp.media, cp);
      } else {
        setPhase(cp.phase === 'paused' ? 'paused' : 'review');
      }
    })();
    return () => {
      mounted.current = false; // a análise continua; a tela só deixa de acompanhar
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const contentWidth = Math.min(width, 900) - spacing.md * 2;
  const tile = Math.floor((contentWidth - GAP * (COLUMNS - 1)) / COLUMNS);

  /** Do zero: descarta a análise anterior. */
  function startFresh() {
    if (!level) return;
    clearCheckpoint();
    resetRunner();
    known.current = new Set();
    setHits([]);
    setSelected(new Set());
    setProgress(null);
    setShownMedia(media);
    run(level, media, null);
  }

  /** Continua uma análise parada pelo usuário. */
  async function continueScan() {
    if (!level) return;
    const cp = await loadCheckpoint().catch(() => null);
    if (cp && cp.level === level) run(level, cp.media, cp);
    else startFresh();
  }

  async function run(lvl: SensitivityLevel, m: ScanMedia, resume: ScanCheckpoint | null) {
    if (resume?.phase !== 'running') setNotice(null);
    const access = await requestGalleryAccess(m);
    if (!mounted.current) return;
    if (access === 'denied') {
      setNotice({ message: 'Sem permissão de acesso à galeria, o detector não consegue analisá-la.', tone: 'error' });
      setPhase(resume ? 'paused' : 'idle');
      return;
    }
    if (access === 'limited') {
      setNotice({ message: 'Acesso limitado: só os itens que você liberou para o app serão analisados.', tone: 'info' });
    }
    startScan(lvl, m, resume).catch(() => {
      if (!mounted.current) return;
      setNotice({ message: 'Não foi possível iniciar o detector neste aparelho.', tone: 'error' });
      setPhase(resume ? 'paused' : 'idle');
    });
  }

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function confirmMove() {
    const chosen = hits.filter((h) => selected.has(h.assetId));
    if (chosen.length === 0) return;
    Alert.alert(
      `Mover ${plural(chosen.length, 'item', 'itens')} para o cofre?`,
      'Cada item é cifrado no cofre e conferido. Depois o sistema pede sua confirmação para apagar os originais da galeria. ' +
        'Os originais podem continuar na lixeira ("Apagados recentemente") ou em backups (Google Fotos, iCloud).',
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Mover', onPress: () => move(chosen) },
      ],
    );
  }

  /** A movimentação roda fora da tela: volta para a galeria, onde os itens vão aparecendo. */
  function move(chosen: ScanHit[]) {
    setNotice(null);
    startMove(chosen, hits);
    onBack();
  }

  const levelInfo = level ? LEVELS[level] : null;
  const scanning = phase === 'scanning';
  const moving = phase === 'moving';
  const canChooseMedia = phase === 'idle' || phase === 'review' || phase === 'paused';
  const pct = progress && progress.total ? Math.round((progress.scanned / progress.total) * 100) : 0;
  const noun = MEDIA_NOUN[shownMedia];

  const header = (
    <View style={styles.headerBlock}>
      <Text style={type.title} accessibilityRole="header">
        Detector automático
      </Text>
      <Text style={type.caption}>
        Analisa fotos e vídeos da galeria aqui no aparelho com um modelo de visão computacional. Nos vídeos, vários
        quadros são examinados. Nenhuma foto, vídeo, pontuação ou lista sai do celular.
      </Text>

      {levelInfo && (
        <View style={styles.levelRow}>
          <Ionicons name="options-outline" size={18} color={colors.champagne} />
          <Text style={[type.body, styles.flex]}>
            Rigor: {levelInfo.title} (&gt; {Math.round(levelInfo.threshold * 100)}%)
          </Text>
          <SecureButton label="Alterar" variant="ghost" onPress={onChangeLevel} disabled={scanning || moving} style={styles.smallBtn} />
        </View>
      )}

      {canChooseMedia && (
        <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel="O que analisar">
          {MEDIA_OPTIONS.map((o) => {
            const on = media === o.value;
            return (
              <Pressable
                key={o.value}
                onPress={() => setMedia(o.value)}
                style={[styles.chip, on && styles.chipOn]}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
              >
                <Text style={[styles.chipText, on && styles.chipTextOn]}>{o.label}</Text>
              </Pressable>
            );
          })}
        </View>
      )}

      {phase === 'loading' && <Text style={type.caption}>Abrindo…</Text>}
      {phase === 'idle' && <SecureButton label="Analisar galeria" icon="scan-outline" onPress={startFresh} disabled={!level} />}
      {phase === 'paused' && progress && (
        <Text style={type.caption}>
          Pausada em {progress.scanned} de {progress.total} {noun}. {plural(progress.hits, 'suspeito', 'suspeitos')} até agora.
        </Text>
      )}
      {phase === 'paused' && <SecureButton label="Continuar análise" icon="play" onPress={continueScan} />}

      {scanning && (
        <View style={styles.progressBox} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: pct }}>
          <Text style={type.caption} accessibilityLiveRegion="polite">
            {progress && progress.total
              ? `Analisando ${progress.scanned} de ${progress.total} ${noun}… ${plural(progress.hits, 'suspeito', 'suspeitos')}`
              : 'Preparando…'}
          </Text>
          <View style={styles.track}>
            <View style={[styles.bar, { width: `${pct}%` }]} />
          </View>
        </View>
      )}
      {scanning && <SecureButton label="Pausar" icon="pause" variant="ghost" onPress={pauseScan} />}
      {scanning && (
        <Text style={type.caption}>
          Pode bloquear a tela ou sair do app: a análise continua em segundo plano (aparece uma notificação discreta). O
          cofre tranca normalmente e, para ver o resultado ou mover itens, é preciso destrancar.
        </Text>
      )}

      {moveStage && <Text style={type.caption}>{moveStage}</Text>}
      {moving && (
        <Text style={type.caption}>Pode voltar para a galeria: os itens aparecem lá conforme são guardados.</Text>
      )}
      {notice && <Notice message={notice.message} tone={notice.tone} />}

      {(phase === 'review' || phase === 'paused') && hits.length > 0 && (
        <SecureButton
          label={`Mover ${selected.size} para o cofre`}
          icon="lock-closed"
          onPress={confirmMove}
          disabled={selected.size === 0}
        />
      )}
      {phase === 'review' && hits.length === 0 && (
        <Text style={[type.subtitle, styles.center]}>Nada acima do limite escolhido.</Text>
      )}
      {(phase === 'review' || phase === 'paused') && (
        <SecureButton
          label={phase === 'paused' ? 'Recomeçar do zero' : 'Analisar de novo'}
          icon="refresh"
          variant="ghost"
          onPress={startFresh}
        />
      )}
      {hits.length > 0 && <Text style={type.caption}>Toque num item para marcar ou desmarcar.</Text>}
    </View>
  );

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <View style={styles.topBar}>
        <SecureButton label="Voltar" icon="arrow-back" variant="ghost" onPress={onBack} style={styles.smallBtn} />
      </View>
      <FlatList
        data={hits}
        keyExtractor={(h) => h.assetId}
        numColumns={COLUMNS}
        key={`cols-${tile}`}
        columnWrapperStyle={{ gap: GAP }}
        ItemSeparatorComponent={() => <View style={{ height: GAP }} />}
        ListHeaderComponent={header}
        renderItem={({ item }) => {
          const on = selected.has(item.assetId);
          const video = item.kind === 'video';
          return (
            <Pressable
              onPress={() => toggle(item.assetId)}
              disabled={moving}
              style={{ width: tile, height: tile }}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              accessibilityLabel={`${video ? 'Vídeo' : 'Foto'} suspeito, ${Math.round(item.score * 100)}%`}
            >
              {/* Item que já está em claro na galeria; sem cache do expo-image. */}
              <Image source={{ uri: item.uri }} style={styles.thumb} contentFit="cover" cachePolicy="none" recyclingKey={item.assetId} />
              {video && (
                <View style={styles.videoTag}>
                  <Ionicons name="videocam" size={14} color={colors.ice} />
                  {item.duration > 0 && <Text style={styles.videoText}>{formatDuration(item.duration)}</Text>}
                </View>
              )}
              <View style={[styles.badge, on && styles.badgeOn]}>
                <Ionicons name={on ? 'checkmark-circle' : 'ellipse-outline'} size={20} color={colors.ice} />
              </View>
              <Text style={styles.score}>{Math.round(item.score * 100)}%</Text>
            </Pressable>
          );
        }}
        contentContainerStyle={[styles.list, { width: contentWidth + spacing.md * 2 }]}
        removeClippedSubviews
        initialNumToRender={18}
      />
    </SafeAreaView>
  );
}

function formatDuration(sec: number): string {
  const s = Math.round(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.onyx },
  flex: { flex: 1 },
  center: { textAlign: 'center' },
  topBar: {
    flexDirection: 'row',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.hairline,
  },
  smallBtn: { paddingHorizontal: spacing.md, minHeight: 40 },
  list: { alignSelf: 'center', padding: spacing.md, paddingBottom: spacing.xl },
  headerBlock: { gap: spacing.md, marginBottom: spacing.md },
  levelRow: {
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
  chips: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' },
  chip: {
    minHeight: 40,
    paddingHorizontal: spacing.md,
    justifyContent: 'center',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.hairline,
    backgroundColor: colors.burgundyDeep,
  },
  chipOn: { backgroundColor: colors.blue, borderColor: colors.blue },
  chipText: { color: colors.ice, fontSize: 14, fontFamily: fonts.body },
  chipTextOn: { fontFamily: fonts.bodySemi, color: colors.onAccent },
  progressBox: { gap: spacing.xs },
  track: { height: 4, borderRadius: 2, backgroundColor: colors.burgundy, overflow: 'hidden' },
  bar: { height: 4, backgroundColor: colors.champagne },
  thumb: { width: '100%', height: '100%', borderRadius: radius.sm, backgroundColor: colors.burgundyDeep },
  videoTag: {
    position: 'absolute',
    top: 6,
    left: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  videoText: { color: colors.ice, fontSize: 11, fontWeight: '700' },
  badge: { position: 'absolute', top: 6, right: 6, borderRadius: 12, backgroundColor: 'rgba(0,0,0,0.45)' },
  badgeOn: { backgroundColor: colors.blue },
  score: {
    position: 'absolute',
    left: 6,
    bottom: 6,
    color: colors.ice,
    fontSize: 12,
    fontFamily: fonts.mono,
    backgroundColor: 'rgba(0,0,0,0.55)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    overflow: 'hidden',
  },
});
