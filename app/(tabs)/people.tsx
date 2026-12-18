import { View, Text, StyleSheet, FlatList, Pressable } from 'react-native'
import { router } from 'expo-router'
import { Users } from 'lucide-react-native'
import { theme } from '@/lib/theme'
import { useApp } from '@/lib/store'
import { formatCents, firstName } from '@/lib/ledger'
import { Avatar } from '@/components/Avatar'
import { EmptyState } from '@/components/EmptyState'
import { DemoBar } from '@/components/DemoBar'

export default function PeopleScreen() {
  const { people } = useApp()

  return (
    <View style={styles.container}>
      <DemoBar />
      <FlatList
        data={people}
        keyExtractor={(p) => p.key}
        contentContainerStyle={styles.content}
        ListHeaderComponent={
          <Text style={styles.intro}>Your net with each person across every loan, in both directions.</Text>
        }
        renderItem={({ item: p }) => {
          const onlyPending = p.openCount === 0 && p.pendingCount > 0
          const color = p.netCents > 0 ? theme.colors.success : p.netCents < 0 ? theme.colors.amber : theme.colors.inkMuted
          const line =
            p.netCents > 0
              ? `${firstName(p.name)} owes you`
              : p.netCents < 0
                ? `You owe ${firstName(p.name)}`
                : onlyPending
                  ? 'Waiting to accept'
                  : p.openCount
                    ? 'Evens out'
                    : 'All settled'
          const shown = onlyPending ? p.pendingCents : Math.abs(p.netCents)
          return (
            <Pressable
              onPress={() => router.push(`/person/${encodeURIComponent(p.key)}`)}
              style={({ pressed }) => [styles.row, pressed && { opacity: 0.85 }]}
              accessibilityRole="button">
              <Avatar name={p.name} size={44} />
              <View style={styles.body}>
                <Text style={styles.name}>{p.name}</Text>
                <Text style={styles.meta}>
                  {p.loanCount} loan{p.loanCount === 1 ? '' : 's'}
                  {p.owedToYouCents && p.youOweCents
                    ? ` · ${formatCents(p.owedToYouCents)} to you, ${formatCents(p.youOweCents)} from you`
                    : ''}
                  {!p.joined ? ' · invite pending' : ''}
                </Text>
              </View>
              <View style={styles.right}>
                <Text style={[styles.net, { color }]}>{formatCents(shown)}</Text>
                <Text style={[styles.netLine, { color }]}>{line}</Text>
              </View>
            </Pressable>
          )
        }}
        ListEmptyComponent={
          <EmptyState
            icon={<Users size={44} color={theme.colors.inkMuted} />}
            title="No one yet"
            subtitle="People show up here once you track a loan with them."
          />
        }
      />
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.colors.background },
  content: { padding: 16, paddingBottom: 40, maxWidth: 720, width: '100%', alignSelf: 'center' },
  intro: { fontSize: 14, color: theme.colors.inkSoft, marginBottom: 14, lineHeight: 20 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.radius,
    marginBottom: 10,
    ...theme.shadow.soft,
  },
  body: { flex: 1 },
  name: { fontSize: 16, fontWeight: '800', color: theme.colors.ink },
  meta: { fontSize: 12, color: theme.colors.inkSoft, marginTop: 3 },
  right: { alignItems: 'flex-end' },
  net: { fontSize: 17, fontWeight: '900' },
  netLine: { fontSize: 12, fontWeight: '700', marginTop: 2 },
})
