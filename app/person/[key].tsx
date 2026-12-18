import { View, Text, ScrollView, StyleSheet } from 'react-native'
import { router, Stack, useLocalSearchParams } from 'expo-router'
import { theme } from '@/lib/theme'
import { useApp } from '@/lib/store'
import { formatCents, firstName, isClosed } from '@/lib/ledger'
import { Avatar } from '@/components/Avatar'
import { LoanRow } from '@/components/LoanRow'
import { SectionHeader } from '@/components/SectionHeader'
import { EmptyState } from '@/components/EmptyState'
import { Button } from '@/components/Button'
import { DemoBar } from '@/components/DemoBar'

export default function PersonScreen() {
  const { key } = useLocalSearchParams<{ key: string }>()
  const decoded = decodeURIComponent(String(key))
  const { people, views } = useApp()
  const person = people.find((p) => p.key === decoded)

  if (!person) {
    return (
      <View style={styles.container}>
        <DemoBar />
        <EmptyState title="Person not found" subtitle="They may not have any loans with you anymore." />
      </View>
    )
  }

  const theirs = views.filter((v) => (v.counterparty.id ?? `name:${v.counterparty.name.toLowerCase()}`) === person.key)
  const open = theirs.filter((v) => !isClosed(v.status))
  const closed = theirs.filter((v) => isClosed(v.status))
  const them = firstName(person.name)
  const color = person.netCents > 0 ? theme.colors.success : person.netCents < 0 ? theme.colors.amber : theme.colors.inkMuted

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ title: person.name }} />
      <DemoBar />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <Avatar name={person.name} size={64} />
          <Text style={styles.name}>{person.name}</Text>
          {!person.joined ? <Text style={styles.pending}>Hasn’t joined IOWho? yet</Text> : null}
        </View>

        <View style={styles.netCard}>
          <Text style={styles.netLabel}>
            {person.netCents > 0 ? `${them} owes you` : person.netCents < 0 ? `You owe ${them}` : 'You’re even'}
          </Text>
          <Text style={[styles.net, { color }]}>{formatCents(Math.abs(person.netCents))}</Text>
          <View style={styles.split}>
            <View style={styles.splitItem}>
              <Text style={styles.splitLabel}>You lent {them}</Text>
              <Text style={[styles.splitValue, { color: theme.colors.success }]}>{formatCents(person.owedToYouCents)}</Text>
            </View>
            <View style={styles.splitItem}>
              <Text style={styles.splitLabel}>{them} lent you</Text>
              <Text style={[styles.splitValue, { color: theme.colors.amber }]}>{formatCents(person.youOweCents)}</Text>
            </View>
          </View>
          <Text style={styles.netNote}>Still owed on open loans, after confirmed payments.</Text>
        </View>

        <View style={styles.section}>
          <SectionHeader title="Open" subtitle={`${open.length} loan${open.length === 1 ? '' : 's'}`} />
          {open.length ? open.map((v) => <LoanRow key={v.loan.id} view={v} onPress={() => router.push(`/loan/${v.loan.id}`)} />) : (
            <Text style={styles.empty}>No open loans with {them}.</Text>
          )}
        </View>
        {closed.length ? (
          <View style={styles.section}>
            <SectionHeader title="Closed" />
            {closed.map((v) => <LoanRow key={v.loan.id} view={v} onPress={() => router.push(`/loan/${v.loan.id}`)} />)}
          </View>
        ) : null}
        <Button title={`New loan with ${them}`} variant="outline" onPress={() => router.push('/loan/new')} />
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.colors.background },
  content: { padding: 16, paddingBottom: 48, maxWidth: 720, width: '100%', alignSelf: 'center' },
  header: { alignItems: 'center', marginBottom: 16, gap: 8 },
  name: { fontSize: 22, fontWeight: '900', color: theme.colors.ink },
  pending: { fontSize: 13, color: theme.colors.inkMuted, fontWeight: '700' },
  netCard: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.radius,
    padding: 18,
    alignItems: 'center',
    marginBottom: 20,
    ...theme.shadow.soft,
  },
  netLabel: { fontSize: 14, fontWeight: '700', color: theme.colors.inkSoft },
  net: { fontSize: 34, fontWeight: '900', marginTop: 4, letterSpacing: -0.5 },
  split: { flexDirection: 'row', gap: 12, marginTop: 14, alignSelf: 'stretch' },
  splitItem: { flex: 1, backgroundColor: theme.colors.surfaceSoft, borderRadius: 12, padding: 12, alignItems: 'center' },
  splitLabel: { fontSize: 12, color: theme.colors.inkSoft, fontWeight: '700' },
  splitValue: { fontSize: 17, fontWeight: '900', marginTop: 2 },
  netNote: { fontSize: 12, color: theme.colors.inkMuted, marginTop: 10 },
  section: { marginBottom: 20 },
  empty: { fontSize: 14, color: theme.colors.inkSoft },
})
