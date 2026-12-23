// Robin Bug — Canais (bloco obrigatório em todo app do Robin Bug).
import { Image } from 'expo-image';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { colors } from '../theme/colors';
import { fonts, radius, spacing, type } from '../theme/typography';

const U = 'eusourobinbug';
type Soc = [name: string, abbr: string, color: string, url: string];

const SOC_MAIN: Soc[] = [
  ['YouTube', 'YT', '#ff0033', `https://www.youtube.com/@${U}`],
  ['Instagram', 'IG', '#d62976', `https://www.instagram.com/${U}`],
  ['TikTok', 'TT', '#111111', `https://www.tiktok.com/@${U}`],
  ['Facebook', 'FB', '#1877f2', 'https://www.facebook.com/profile.php?id=61597163637330'],
  ['Kwai', 'KW', '#ff7a00', `https://www.kwai.com/@${U}`],
  ['X', 'X', '#000000', `https://x.com/${U}`],
];
const SOC_FORUM: Soc[] = [
  ['Reddit', 'RD', '#ff4500', `https://www.reddit.com/user/${U}`],
  ['GitHub', 'GH', '#24292f', `https://github.com/${U}`],
  ['TabNews', 'TN', '#0e7a4a', `https://www.tabnews.com.br/${U}`],
];

/** Degradê transparente → escuro sob a legenda, sem dependência nativa extra. */
function Fade() {
  const steps = [0.08, 0.2, 0.36, 0.52, 0.68, 0.8, 0.88, 0.92];
  return (
    <View pointerEvents="none" style={styles.fade}>
      {steps.map((a) => (
        <View key={a} style={{ flex: 1, backgroundColor: `rgba(3, 5, 10, ${a})` }} />
      ))}
    </View>
  );
}

function Links({ list }: { list: Soc[] }) {
  return (
    <View style={styles.socials}>
      {list.map(([n, a, c, u]) => (
        <Pressable
          key={n}
          onPress={() => Linking.openURL(u).catch(() => undefined)}
          accessibilityRole="link"
          accessibilityLabel={`${n} @${U}`}
          accessibilityHint="Abre no navegador. O cofre é trancado ao sair do app."
          style={({ pressed }) => [styles.soc, pressed && styles.pressed]}
        >
          <View style={[styles.socBadge, { backgroundColor: c }]}>
            <Text style={styles.socAbbr}>{a}</Text>
          </View>
          <Text style={styles.socName} numberOfLines={1}>
            {n}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

export function BrandFooter({ appName = 'AfterHours' }: { appName?: string }) {
  return (
    <View style={styles.brand}>
      <View style={styles.banner}>
        <Image
          source={require('../../assets/robin-bug.webp')}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          contentPosition={{ left: '72%', top: '50%' }}
          accessibilityLabel="Robin Bug, personagem de capuz com rosto de LED sorrindo, segurando uma lupa diante do computador"
        />
        <Fade />
        <View style={styles.cap}>
          <Text style={styles.capTitle}>
            Robin <Text style={styles.capEm}>Bug</Text> — @eusourobinbug! 🎭🏹
          </Text>
          <Text style={styles.capSub}>Criado por Robin Bug</Text>
        </View>
      </View>
      <Text style={[type.section, styles.group]}>Redes</Text>
      <Links list={SOC_MAIN} />
      <Text style={[type.section, styles.group]}>Fóruns e comunidades</Text>
      <Links list={SOC_FORUM} />
      <Text style={styles.sig}>{appName} · por Robin Bug — @eusourobinbug</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  brand: {
    marginTop: 22,
    borderTopWidth: 1,
    borderTopColor: colors.line,
    paddingTop: 20,
    paddingBottom: spacing.sm,
  },
  banner: {
    width: '100%',
    aspectRatio: 16 / 9,
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: '#05070c',
    borderWidth: 1,
    borderColor: colors.line,
    justifyContent: 'flex-end',
  },
  fade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: '62%' },
  cap: { paddingHorizontal: 14, paddingBottom: 12, paddingTop: 40 },
  capTitle: { fontFamily: fonts.display, fontSize: 19, lineHeight: 23, color: '#f2f5fb' },
  capEm: { color: '#ff4558' },
  capSub: { fontFamily: fonts.body, fontSize: 13, color: '#9fb6d6', marginTop: 2 },
  group: { marginTop: 12 },
  socials: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 12 },
  soc: {
    flexBasis: '31%',
    flexGrow: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 8,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.btn,
    backgroundColor: colors.surface,
  },
  pressed: { transform: [{ scale: 0.97 }] },
  socBadge: { width: 20, height: 20, borderRadius: 7, alignItems: 'center', justifyContent: 'center' },
  socAbbr: { fontFamily: fonts.mono, fontSize: 9, color: '#fff' },
  socName: { flexShrink: 1, fontFamily: fonts.bodySemi, fontSize: 12, color: colors.fg },
  sig: { marginTop: 14, textAlign: 'center', fontFamily: fonts.body, fontSize: 12, color: colors.muted },
});
