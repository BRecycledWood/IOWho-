import { useState } from 'react'
import { View, Text, StyleSheet, Pressable } from 'react-native'
import { router } from 'expo-router'
import { ChevronRight } from 'lucide-react-native'
import { theme } from '@/lib/theme'
import { app } from '@/lib/store'
import { Avatar } from '@/components/Avatar'
import { SmallButton, ErrorText } from '@/components/ui'
import type { NeedItem, LoanView } from '@/lib/ledger'

/** One item in the "Needs you" list, with quick actions where it's safe. */
export function NeedCard({ need, view }: { need: NeedItem; view?: LoanView }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    setError(null)
    try {
      await fn()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.')
    } finally {
      setBusy(false)
    }
  }

  const open = () => router.push(`/loan/${need.loanId}`)

  return (
    <View style={styles.card}>
      <Pressable onPress={open} style={styles.row} accessibilityRole="button" accessibilityLabel={need.title}>
        <Avatar name={view?.counterparty.name ?? '?'} size={36} />
        <View style={styles.text}>
          <Text style={styles.title}>{need.title}</Text>
          <Text style={styles.subtitle} numberOfLines={3}>{need.subtitle}</Text>
        </View>
        <ChevronRight size={18} color={theme.colors.inkMuted} />
      </Pressable>
      <ErrorText>{error}</ErrorText>
      <View style={styles.actions}>
        {need.kind === 'confirm_payment' && need.paymentId ? (
          <>
            <SmallButton title="Got it" disabled={busy} onPress={() => act(() => app.respondPayment(need.paymentId!, true))} />
            <SmallButton title="Didn’t get it" variant="outline" disabled={busy} onPress={open} />
          </>
        ) : need.kind === 'proposal' && need.proposalId ? (
          <>
            <SmallButton title="Accept" disabled={busy} onPress={() => act(() => app.respondProposal(need.proposalId!, true))} />
            <SmallButton title="Decline" variant="outline" disabled={busy} onPress={() => act(() => app.respondProposal(need.proposalId!, false))} />
          </>
        ) : need.kind === 'invite' ? (
          <>
            <SmallButton title="Looks right" disabled={busy} onPress={() => act(() => app.respondToLoan(need.loanId, true))} />
            <SmallButton title="Review" variant="outline" disabled={busy} onPress={open} />
          </>
        ) : (
          <SmallButton title="Open loan" variant="outline" onPress={open} />
        )}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: '#E1D6EC',
    borderLeftWidth: 4,
    borderLeftColor: theme.colors.primary,
    borderRadius: 14,
    padding: 14,
    marginBottom: 10,
    ...theme.shadow.soft,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  text: { flex: 1 },
  title: { fontSize: 15, fontWeight: '800', color: theme.colors.ink },
  subtitle: { fontSize: 13, color: theme.colors.inkSoft, marginTop: 2, lineHeight: 18 },
  actions: { flexDirection: 'row', gap: 8, marginTop: 12, flexWrap: 'wrap' },
})
