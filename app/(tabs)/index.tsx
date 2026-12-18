import { View, Text, ScrollView, StyleSheet, RefreshControl, Pressable } from 'react-native'
import { router } from 'expo-router'
import { CircleCheck } from 'lucide-react-native'
import { theme } from '@/lib/theme'
import { app, useApp } from '@/lib/store'
import { formatCents, firstName, isOpen, shortDate, daysBetween } from '@/lib/ledger'
import { StatCard } from '@/components/StatCard'
import { SectionHeader } from '@/components/SectionHeader'
import { FAB } from '@/components/FAB'
import { LoanRow } from '@/components/LoanRow'
import { NeedCard } from '@/components/NeedCard'
import { DemoBar } from '@/components/DemoBar'
import { Avatar } from '@/components/Avatar'
import { ErrorText } from '@/components/ui'

function greeting() {
  const h = new Date().getHours()
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'
}

export default function Home() {
  const { me, views, needs, totals, state, today, viewerId } = useApp()
  const byId = new Map(views.map((v) => [v.loan.id, v]))

  const dueSoon = views
    .filter((v) => isOpen(v.status) && v.loan.dueDate && v.loan.dueDate >= today && daysBetween(today, v.loan.dueDate) <= 7)
    .sort((a, b) => (a.loan.dueDate! < b.loan.dueDate! ? -1 : 1))
  const overdue = views.filter((v) => v.status === 'overdue')
  const waiting = views.filter((v) => v.waitingOn === 'them')

  const recent = (state.snapshot?.activity ?? [])
    .slice()
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 5)
  const nameFor = (id: string) =>
    id === viewerId ? 'You' : state.snapshot?.members.find((m) => m.id === id)?.fullName ?? 'Someone'

  const netLabel = totals.netCents > 0 ? 'You’re up' : totals.netCents < 0 ? 'You’re in the hole' : 'All square'

  return (
    <View style={styles.flex}>
      <DemoBar />
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={state.loading && !!state.snapshot} onRefresh={() => app.refresh()} />}>
        <Text style={styles.greeting}>
          {greeting()}{me ? `, ${firstName(me.fullName)}` : ''}.
        </Text>
        <Text style={styles.title}>
          Who’s in the hole? <Text style={styles.titleAccent}>{netLabel}.</Text>
        </Text>
        <ErrorText>{state.error}</ErrorText>

        <View style={styles.statsRow}>
          <StatCard
            label="Owed to you"
            value={formatCents(totals.owedToYouCents)}
            subtitle={totals.pendingInCents ? `${formatCents(totals.pendingInCents)} to confirm` : `${overdue.filter((v) => v.role === 'lender').length} overdue`}
            color={theme.colors.success}
            softColor={theme.colors.successSoft}
            style={styles.stat}
          />
          <StatCard
            label="You owe"
            value={formatCents(totals.youOweCents)}
            subtitle={totals.pendingOutCents ? `${formatCents(totals.pendingOutCents)} awaiting OK` : `${overdue.filter((v) => v.role === 'borrower').length} overdue`}
            color={theme.colors.amber}
            softColor={theme.colors.amberSoft}
            style={styles.stat}
          />
        </View>
        <View style={styles.netRow}>
          <Text style={styles.netLabel}>Net</Text>
          <Text style={[styles.netValue, { color: totals.netCents >= 0 ? theme.colors.success : theme.colors.red }]}>
            {formatCents(totals.netCents, { sign: true })}
          </Text>
          <Text style={styles.netNote}>Counts confirmed payments only</Text>
        </View>

        <View style={styles.section}>
          <SectionHeader
            title="Needs you"
            subtitle={needs.length ? `${needs.length} thing${needs.length === 1 ? '' : 's'} waiting on your answer` : undefined}
          />
          {needs.length ? (
            needs.map((n) => <NeedCard key={n.key} need={n} view={byId.get(n.loanId)} />)
          ) : (
            <View style={styles.allClear}>
              <CircleCheck size={20} color={theme.colors.success} />
              <Text style={styles.allClearText}>Nothing waiting on you. Nice.</Text>
            </View>
          )}
        </View>

        {overdue.length + dueSoon.length > 0 ? (
          <View style={styles.section}>
            <SectionHeader title="Coming due" subtitle="Overdue and due in the next 7 days" />
            {[...overdue, ...dueSoon].map((v) => (
              <LoanRow key={v.loan.id} view={v} onPress={() => router.push(`/loan/${v.loan.id}`)} />
            ))}
          </View>
        ) : null}

        {waiting.length ? (
          <View style={styles.section}>
            <SectionHeader title="Waiting on others" subtitle="You’ve done your part" />
            {waiting.map((v) => (
              <Pressable key={v.loan.id} onPress={() => router.push(`/loan/${v.loan.id}`)} style={styles.waitRow} accessibilityRole="button">
                <Avatar name={v.counterparty.name} size={30} />
                <Text style={styles.waitText} numberOfLines={2}>{v.waitingLabel}</Text>
                <Text style={styles.waitAmount}>{formatCents(v.amountCents)}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        <View style={styles.section}>
          <SectionHeader title="Recent activity" subtitle="Shared with the other person on each loan" />
          {recent.length ? (
            recent.map((a) => (
              <Pressable key={a.id} onPress={() => router.push(`/loan/${a.loanId}`)} style={styles.actRow} accessibilityRole="button">
                <Text style={styles.actText}>
                  <Text style={styles.actWho}>{nameFor(a.actorId)}</Text> {a.detail}
                </Text>
                <Text style={styles.actWhen}>{shortDate(a.createdAt.slice(0, 10))}</Text>
              </Pressable>
            ))
          ) : (
            <Text style={styles.empty}>No activity yet. Add your first loan below.</Text>
          )}
        </View>
      </ScrollView>
      <View style={styles.fab}>
        <FAB title="New loan" onPress={() => router.push('/loan/new')} />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: theme.colors.background },
  container: { flex: 1 },
  content: { padding: 16, paddingBottom: 110, maxWidth: 720, width: '100%', alignSelf: 'center' },
  greeting: { fontSize: 14, fontWeight: '700', color: theme.colors.inkSoft },
  title: { fontSize: 24, fontWeight: '900', color: theme.colors.ink, marginTop: 4, marginBottom: 16, letterSpacing: -0.5 },
  titleAccent: { color: theme.colors.primary },
  statsRow: { flexDirection: 'row', gap: 10 },
  stat: { flex: 1 },
  netRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
    marginTop: 10,
    marginBottom: 20,
    paddingHorizontal: 4,
    flexWrap: 'wrap',
  },
  netLabel: { fontSize: 14, fontWeight: '700', color: theme.colors.inkSoft },
  netValue: { fontSize: 18, fontWeight: '900' },
  netNote: { fontSize: 12, color: theme.colors.inkMuted },
  section: { marginBottom: 22 },
  allClear: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 14,
    backgroundColor: theme.colors.successSoft,
    borderRadius: 14,
  },
  allClearText: { fontSize: 14, fontWeight: '700', color: theme.colors.success },
  waitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.borderSoft,
  },
  waitText: { flex: 1, fontSize: 14, color: theme.colors.ink },
  waitAmount: { fontSize: 14, fontWeight: '800', color: theme.colors.inkSoft },
  actRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.borderSoft,
  },
  actText: { flex: 1, fontSize: 14, color: theme.colors.inkSoft, lineHeight: 20 },
  actWho: { fontWeight: '800', color: theme.colors.ink },
  actWhen: { fontSize: 12, color: theme.colors.inkMuted, marginTop: 2 },
  empty: { fontSize: 14, color: theme.colors.inkSoft },
  fab: { position: 'absolute', right: 16, bottom: 20 },
})
