import { useMemo } from 'react'
import { View, Text, StyleSheet, SectionList, Pressable } from 'react-native'
import { router } from 'expo-router'
import { Activity as ActivityIcon } from 'lucide-react-native'
import { theme } from '@/lib/theme'
import { useApp } from '@/lib/store'
import { addDays, formatCents, shortDate, todayISO } from '@/lib/ledger'
import { EmptyState } from '@/components/EmptyState'
import { DemoBar } from '@/components/DemoBar'
import type { ActivityKind } from '@/types/app'

const DOT: Partial<Record<ActivityKind, string>> = {
  payment_confirmed: theme.colors.success,
  payment_logged: theme.colors.success,
  payment_rejected: theme.colors.red,
  dispute_opened: theme.colors.amber,
  loan_declined: theme.colors.red,
  forgiven: theme.colors.primary,
  nudge_sent: theme.colors.amber,
}

function dayLabel(iso: string) {
  const t = todayISO()
  if (iso === t) return 'Today'
  if (iso === addDays(t, -1)) return 'Yesterday'
  return shortDate(iso)
}

function timeOf(ts: string) {
  return new Date(ts).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
}

export default function ActivityScreen() {
  const { state, viewerId, views } = useApp()
  const snap = state.snapshot

  const sections = useMemo(() => {
    if (!snap) return []
    const loanName = new Map(views.map((v) => [v.loan.id, v.counterparty.name]))
    const items = snap.activity
      .slice()
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((a) => ({
        ...a,
        who: a.actorId === viewerId ? 'You' : snap.members.find((m) => m.id === a.actorId)?.fullName ?? 'Someone',
        with: loanName.get(a.loanId) ?? '',
        day: todayISO(new Date(a.createdAt)),
      }))
    const groups = new Map<string, typeof items>()
    items.forEach((i) => groups.set(i.day, [...(groups.get(i.day) ?? []), i]))
    return [...groups.entries()].map(([day, data]) => ({ title: dayLabel(day), data }))
  }, [snap, viewerId, views])

  return (
    <View style={styles.container}>
      <DemoBar />
      <SectionList
        sections={sections}
        keyExtractor={(i) => i.id}
        contentContainerStyle={styles.content}
        stickySectionHeadersEnabled={false}
        renderSectionHeader={({ section }) => <Text style={styles.day}>{section.title}</Text>}
        renderItem={({ item }) => (
          <Pressable onPress={() => router.push(`/loan/${item.loanId}`)} style={styles.row} accessibilityRole="button">
            <View style={[styles.dot, { backgroundColor: DOT[item.kind] ?? theme.colors.inkMuted }]} />
            <View style={styles.body}>
              <Text style={styles.text}>
                <Text style={styles.who}>{item.who}</Text> {item.detail}
              </Text>
              <Text style={styles.meta}>
                Loan with {item.with} · {timeOf(item.createdAt)}
              </Text>
            </View>
            {item.amountCents ? <Text style={styles.amount}>{formatCents(item.amountCents)}</Text> : null}
          </Pressable>
        )}
        ListEmptyComponent={
          <EmptyState
            icon={<ActivityIcon size={44} color={theme.colors.inkMuted} />}
            title="Quiet so far"
            subtitle="Everything you and the other person do on a loan shows up here."
          />
        }
      />
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.colors.background },
  content: { padding: 16, paddingBottom: 40, maxWidth: 720, width: '100%', alignSelf: 'center' },
  day: {
    fontSize: 13,
    fontWeight: '800',
    color: theme.colors.inkMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginTop: 12,
    marginBottom: 6,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.borderSoft,
  },
  dot: { width: 10, height: 10, borderRadius: 5, marginTop: 6 },
  body: { flex: 1 },
  text: { fontSize: 14, color: theme.colors.inkSoft, lineHeight: 20 },
  who: { fontWeight: '800', color: theme.colors.ink },
  meta: { fontSize: 12, color: theme.colors.inkMuted, marginTop: 2 },
  amount: { fontSize: 14, fontWeight: '800', color: theme.colors.ink },
})
