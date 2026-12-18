import { useState } from 'react'
import { View, Text, ScrollView, StyleSheet, Pressable, Share, Platform } from 'react-native'
import { router, Stack } from 'expo-router'
import * as Clipboard from 'expo-clipboard'
import { ArrowDownLeft, ArrowUpRight, Link2, Check } from 'lucide-react-native'
import { theme } from '@/lib/theme'
import { app, useApp } from '@/lib/store'
import { assertNewLoan, formatCents, inviteUrl, toCents, todayISO, firstName, LedgerError } from '@/lib/ledger'
import { Input } from '@/components/Input'
import { Button } from '@/components/Button'
import { ChipGroup, DateField, ErrorText, FieldLabel, Banner } from '@/components/ui'
import type { Role } from '@/types/app'

export default function NewLoan() {
  const { state, viewerId, isDemo } = useApp()
  const members = (state.snapshot?.members ?? []).filter((m) => m.id !== viewerId)

  const [myRole, setMyRole] = useState<Role>('lender')
  const [personId, setPersonId] = useState<string>('new')
  const [name, setName] = useState('')
  const [contact, setContact] = useState('')
  const [amount, setAmount] = useState('')
  const [startDate, setStartDate] = useState(todayISO())
  const [dueDate, setDueDate] = useState('')
  const [description, setDescription] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<{ loanId: string; token: string | null; name: string } | null>(null)
  const [copied, setCopied] = useState(false)

  const picked = members.find((m) => m.id === personId)

  const submit = async () => {
    setError(null)
    const counterpartyName = picked ? picked.fullName : name.trim()
    const amountCents = toCents(amount)
    const input = {
      myRole,
      counterpartyName,
      counterpartyId: picked?.id,
      counterpartyContact: picked ? picked.email : contact.trim() || undefined,
      amountCents,
      startDate,
      dueDate: dueDate || undefined,
      description: description.trim() || undefined,
    }
    try {
      assertNewLoan(input)
      setBusy(true)
      const res = await app.createLoan(input)
      setDone({ loanId: res.loanId, token: res.inviteToken, name: counterpartyName })
    } catch (e) {
      setError(e instanceof LedgerError || e instanceof Error ? e.message : 'Couldn’t save the loan.')
    } finally {
      setBusy(false)
    }
  }

  if (done) {
    const link = done.token ? inviteUrl(done.token) : null
    const them = firstName(done.name)
    const message = link
      ? `Hey ${them}, I put our ${formatCents(toCents(amount))} on IOWho? so we both see the same numbers. Can you confirm it? ${link}`
      : ''
    return (
      <ScrollView style={styles.container} contentContainerStyle={styles.content}>
        <Stack.Screen options={{ title: 'Invite sent' }} />
        <View style={styles.doneIcon}>
          <Check size={32} color={theme.colors.white} />
        </View>
        <Text style={styles.doneTitle}>Saved. Now it’s {them}’s turn.</Text>
        <Text style={styles.doneText}>
          {link
            ? `Send ${them} this link. Once they accept, you’ll both see the same loan and every payment.`
            : `${them} is already on IOWho?, so they’ll find this in their Needs you list. It counts as agreed once they accept.`}
        </Text>
        {link ? (
          <>
            <View style={styles.linkBox}>
              <Link2 size={18} color={theme.colors.primary} />
              <Text style={styles.linkText} selectable numberOfLines={1}>{link}</Text>
            </View>
            <View style={styles.row}>
              <View style={styles.flex}>
                <Button
                  title={copied ? 'Copied' : 'Copy link'}
                  variant="outline"
                  onPress={async () => {
                    await Clipboard.setStringAsync(message)
                    setCopied(true)
                  }}
                />
              </View>
              <View style={styles.flex}>
                <Button
                  title="Share"
                  onPress={async () => {
                    try {
                      await Share.share({ message })
                    } catch {
                      await Clipboard.setStringAsync(message)
                      setCopied(true)
                    }
                  }}
                />
              </View>
            </View>
            {isDemo ? (
              <Banner tone="info" title="Try the other side" style={{ marginTop: 16 }}>
                In the demo, open the invite, then use “View as” to switch to another person and accept it as them.
              </Banner>
            ) : null}
            {isDemo ? (
              <Button title="Open the invite" variant="ghost" onPress={() => router.replace(`/invite/${done.token}`)} />
            ) : null}
          </>
        ) : null}
        <View style={{ height: 12 }} />
        <Button title="View the loan" variant={link ? 'ghost' : 'primary'} onPress={() => router.replace(`/loan/${done.loanId}`)} />
      </ScrollView>
    )
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <FieldLabel>Which way did the money go?</FieldLabel>
      <View style={styles.row}>
        <DirectionCard
          selected={myRole === 'lender'}
          onPress={() => setMyRole('lender')}
          title="I lent money"
          subtitle="They owe me"
          icon={<ArrowUpRight size={20} color={myRole === 'lender' ? theme.colors.white : theme.colors.success} />}
          color={theme.colors.success}
        />
        <DirectionCard
          selected={myRole === 'borrower'}
          onPress={() => setMyRole('borrower')}
          title="I borrowed money"
          subtitle="I owe them"
          icon={<ArrowDownLeft size={20} color={myRole === 'borrower' ? theme.colors.white : theme.colors.amber} />}
          color={theme.colors.amber}
        />
      </View>

      <FieldLabel>{myRole === 'lender' ? 'Who borrowed it?' : 'Who lent it to you?'}</FieldLabel>
      {members.length ? (
        <ChipGroup
          options={[...members.map((m) => ({ value: m.id, label: m.fullName })), { value: 'new', label: '+ Someone new' }]}
          value={personId}
          onChange={setPersonId}
          style={{ marginBottom: 14 }}
        />
      ) : null}
      {!picked ? (
        <>
          <Input label="Their name" value={name} onChangeText={setName} placeholder="e.g. Sam Rivera" autoCapitalize="words" />
          <Input
            label="Their email (optional)"
            value={contact}
            onChangeText={setContact}
            placeholder="name@email.com"
            autoCapitalize="none"
            keyboardType="email-address"
          />
          <Text style={styles.hint}>If they’re already on IOWho?, we’ll link you straight away.</Text>
        </>
      ) : null}

      <Input label="Amount ($)" value={amount} onChangeText={setAmount} placeholder="0.00" keyboardType="decimal-pad" />
      <Input label="What’s it for? (optional)" value={description} onChangeText={setDescription} placeholder="Concert tickets, rent, a ride…" />
      <DateField label="Date of the loan" value={startDate} onChange={setStartDate} quick="past" />
      <DateField label="Pay back by (optional)" value={dueDate} onChange={setDueDate} allowEmpty />

      <Text style={styles.note}>
        {picked
          ? `${firstName(picked.fullName)} will be asked to confirm this. Nothing counts as agreed until they do.`
          : 'Next, you’ll get a link to send them. Nothing counts as agreed until they accept.'}
      </Text>
      <ErrorText>{error}</ErrorText>
      <Button title={picked ? `Send to ${firstName(picked.fullName)}` : 'Save and get invite link'} onPress={submit} loading={busy} />
      <View style={{ height: 8 }} />
      <Button title="Cancel" variant="ghost" onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))} />
    </ScrollView>
  )
}

function DirectionCard({
  selected,
  onPress,
  title,
  subtitle,
  icon,
  color,
}: {
  selected: boolean
  onPress: () => void
  title: string
  subtitle: string
  icon: React.ReactNode
  color: string
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      style={[styles.dir, selected && { backgroundColor: color, borderColor: color }]}>
      {icon}
      <Text style={[styles.dirTitle, selected && { color: theme.colors.white }]}>{title}</Text>
      <Text style={[styles.dirSub, selected && { color: 'rgba(255,255,255,0.85)' }]}>{subtitle}</Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.colors.background },
  content: { padding: 20, paddingBottom: 48, maxWidth: 640, width: '100%', alignSelf: 'center' },
  row: { flexDirection: 'row', gap: 10, marginBottom: 18 },
  flex: { flex: 1 },
  dir: {
    flex: 1,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surface,
    gap: 4,
  },
  dirTitle: { fontSize: 15, fontWeight: '800', color: theme.colors.ink, marginTop: 6 },
  dirSub: { fontSize: 13, color: theme.colors.inkSoft },
  hint: { fontSize: 12, color: theme.colors.inkMuted, marginTop: -10, marginBottom: 16 },
  note: { fontSize: 13, color: theme.colors.inkSoft, lineHeight: 19, marginBottom: 14 },
  doneIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: theme.colors.success,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    marginTop: 12,
    marginBottom: 16,
  },
  doneTitle: { fontSize: 22, fontWeight: '900', color: theme.colors.ink, textAlign: 'center' },
  doneText: { fontSize: 15, color: theme.colors.inkSoft, textAlign: 'center', lineHeight: 22, marginTop: 8, marginBottom: 20 },
  linkBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 14,
    borderRadius: 12,
    backgroundColor: theme.colors.primarySoft,
    marginBottom: 14,
  },
  linkText: { flex: 1, fontSize: 14, fontWeight: '700', color: theme.colors.primaryDark, ...(Platform.OS === 'web' ? { wordBreak: 'break-all' } as object : {}) },
})
