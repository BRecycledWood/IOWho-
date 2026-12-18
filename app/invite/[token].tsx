import { useEffect, useState } from 'react'
import { View, Text, ScrollView, StyleSheet } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { Handshake } from 'lucide-react-native'
import { theme } from '@/lib/theme'
import { app, useApp } from '@/lib/store'
import { auth } from '@/lib/auth'
import { pendingInvite } from '@/lib/pendingInvite'
import { formatCents, shortDate } from '@/lib/ledger'
import { Button } from '@/components/Button'
import { Input } from '@/components/Input'
import { Banner, ErrorText } from '@/components/ui'
import { DemoBar } from '@/components/DemoBar'
import type { InvitePreview } from '@/types/app'

export default function InviteScreen() {
  const { token } = useLocalSearchParams<{ token: string }>()
  const { viewerId, isDemo, state } = useApp()
  const [preview, setPreview] = useState<InvitePreview | null | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [declining, setDeclining] = useState(false)
  const [reason, setReason] = useState('')
  const signedIn = Boolean(auth.getSession())

  useEffect(() => {
    let live = true
    app
      .getInvite(String(token))
      .then((p) => live && setPreview(p))
      .catch((e) => live && (setPreview(null), setError(e instanceof Error ? e.message : 'Couldn’t open the invite.')))
    return () => {
      live = false
    }
  }, [token, viewerId, state.version])

  const ownInvite = preview && state.snapshot?.loans.some((l) => l.id === preview.loanId && l.createdBy === viewerId)

  const accept = async () => {
    if (!signedIn) {
      pendingInvite.set(String(token))
      router.push('/auth/sign-up')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const { loanId } = await app.acceptInvite(String(token))
      router.replace(`/loan/${loanId}`)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t accept.')
    } finally {
      setBusy(false)
    }
  }

  const decline = async () => {
    setBusy(true)
    setError(null)
    try {
      await app.declineInvite(String(token), reason)
      router.replace('/(tabs)')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t decline.')
    } finally {
      setBusy(false)
    }
  }

  if (preview === undefined) {
    return (
      <View style={styles.container}>
        <Text style={styles.loading}>Opening invite…</Text>
      </View>
    )
  }

  if (!preview) {
    return (
      <View style={styles.container}>
        <ScrollView contentContainerStyle={styles.content}>
          <Banner tone="bad" title="This invite link doesn’t work">
            {error ?? 'It may have expired or been withdrawn. Ask the person who sent it to share a new one.'}
          </Banner>
          <Button title="Go to IOWho?" onPress={() => router.replace(signedIn ? '/(tabs)' : '/auth/welcome')} />
        </ScrollView>
      </View>
    )
  }

  const answered = preview.agreement !== 'pending'
  const youBorrow = preview.yourRole === 'borrower'

  return (
    <View style={styles.container}>
      {signedIn ? <DemoBar /> : null}
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.icon}>
          <Handshake size={34} color={theme.colors.white} />
        </View>
        <Text style={styles.kicker}>{preview.fromName} added a loan with you</Text>
        <Text style={styles.amount}>{formatCents(preview.amountCents)}</Text>
        <Text style={styles.direction}>
          {youBorrow ? `${preview.fromName} lent you this` : `You lent this to ${preview.fromName}`}
        </Text>

        <View style={styles.card}>
          {preview.description ? <Row label="For" value={preview.description} /> : null}
          <Row label="Date of the loan" value={shortDate(preview.startDate)} />
          <Row label="Pay back by" value={preview.dueDate ? shortDate(preview.dueDate) : 'No due date'} />
          {preview.confirmedPaidCents ? <Row label="Already paid back" value={formatCents(preview.confirmedPaidCents)} /> : null}
        </View>

        {answered ? (
          <Banner tone="info" title="This invite has already been answered">
            {signedIn ? 'Find the loan in your Loans tab.' : 'Sign in to see it.'}
          </Banner>
        ) : ownInvite ? (
          <Banner tone="info" title="This is your own invite">
            {isDemo
              ? 'To try the other side, tap “View as…” above and pick someone else, then come back here and accept as them.'
              : `Send this link to the other person so they can accept it.`}
          </Banner>
        ) : (
          <>
            <Text style={styles.explain}>
              Accepting means you both agree on these numbers. You’ll see the same balance and every payment, and either of you can log a payment or ask for a change.
            </Text>
            <ErrorText>{error}</ErrorText>
            {declining ? (
              <>
                <Input label="What doesn’t look right? (optional)" value={reason} onChangeText={setReason} placeholder="e.g. It was $40, not $50" multiline minHeight={80} />
                <Button title="Decline" variant="danger" loading={busy} onPress={decline} />
                <View style={{ height: 8 }} />
                <Button title="Back" variant="ghost" onPress={() => setDeclining(false)} />
              </>
            ) : (
              <>
                <Button title={signedIn ? 'Accept' : 'Sign up to accept'} loading={busy} onPress={accept} />
                <View style={{ height: 8 }} />
                {signedIn ? (
                  <Button title="This doesn’t look right" variant="outline" onPress={() => setDeclining(true)} />
                ) : (
                  <Button
                    title="I already have an account"
                    variant="outline"
                    onPress={() => {
                      pendingInvite.set(String(token))
                      router.push('/auth/sign-in')
                    }}
                  />
                )}
              </>
            )}
          </>
        )}
        <Text style={styles.footer}>IOWho? keeps track of who owes who. It never moves money.</Text>
      </ScrollView>
    </View>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue}>{value}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.colors.background },
  content: { padding: 24, paddingBottom: 48, maxWidth: 560, width: '100%', alignSelf: 'center' },
  loading: { padding: 32, textAlign: 'center', color: theme.colors.inkSoft },
  icon: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: theme.colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    marginBottom: 16,
  },
  kicker: { fontSize: 16, fontWeight: '700', color: theme.colors.inkSoft, textAlign: 'center' },
  amount: { fontSize: 40, fontWeight: '900', color: theme.colors.ink, textAlign: 'center', marginTop: 6, letterSpacing: -1 },
  direction: { fontSize: 15, color: theme.colors.primaryDark, fontWeight: '700', textAlign: 'center', marginBottom: 20 },
  card: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.radius,
    paddingHorizontal: 16,
    marginBottom: 18,
  },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: theme.colors.borderSoft },
  rowLabel: { fontSize: 14, color: theme.colors.inkSoft },
  rowValue: { fontSize: 14, fontWeight: '800', color: theme.colors.ink, flexShrink: 1, textAlign: 'right', marginLeft: 12 },
  explain: { fontSize: 14, color: theme.colors.inkSoft, lineHeight: 21, marginBottom: 16 },
  footer: { fontSize: 12, color: theme.colors.inkMuted, textAlign: 'center', marginTop: 24 },
})
