import { useState, type ReactNode } from 'react'
import { View, Text, ScrollView, StyleSheet, Pressable, Share, Linking } from 'react-native'
import { router, Stack, useLocalSearchParams } from 'expo-router'
import * as Clipboard from 'expo-clipboard'
import { Banknote, BellRing, CalendarClock, CircleDollarSign, Flag, Gift } from 'lucide-react-native'
import { theme } from '@/lib/theme'
import { app, useApp, useLoan } from '@/lib/store'
import {
  describeProposal,
  directionLabel,
  firstName,
  formatCents,
  inviteUrl,
  isClosed,
  methodLabel,
  nudgeMessage,
  shortDate,
  toCents,
  todayISO,
  type LoanView,
} from '@/lib/ledger'
import { Avatar } from '@/components/Avatar'
import { Button } from '@/components/Button'
import { Input } from '@/components/Input'
import { ProgressRing } from '@/components/ProgressRing'
import { SectionHeader } from '@/components/SectionHeader'
import { StatusBadge } from '@/components/StatusBadge'
import { EmptyState } from '@/components/EmptyState'
import { DemoBar } from '@/components/DemoBar'
import { Banner, ChipGroup, DateField, ErrorText, FieldLabel, Sheet, SmallButton } from '@/components/ui'
import type { Member, PaymentMethod, PaymentRecord, ReminderTone } from '@/types/app'

type SheetKind = null | 'pay' | 'propose' | 'decline' | 'reject' | 'dispute' | 'nudge' | 'forgive' | 'cancel'

const METHODS: { value: PaymentMethod; label: string }[] = [
  { value: 'cash', label: 'Cash' },
  { value: 'venmo', label: 'Venmo' },
  { value: 'cash-app', label: 'Cash App' },
  { value: 'zelle', label: 'Zelle' },
  { value: 'paypal', label: 'PayPal' },
  { value: 'bank-transfer', label: 'Bank transfer' },
  { value: 'check', label: 'Check' },
  { value: 'other', label: 'Other' },
]

export default function LoanDetail() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const v = useLoan(id)
  const { state, viewerId, isDemo } = useApp()
  const [sheet, setSheet] = useState<SheetKind>(null)
  const [rejecting, setRejecting] = useState<PaymentRecord | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (!v) {
    return (
      <View style={styles.container}>
        <Stack.Screen options={{ title: 'Loan' }} />
        <DemoBar />
        <EmptyState
          title={state.snapshot ? 'Loan not found' : 'Loading…'}
          subtitle={state.snapshot ? 'This loan isn’t one of yours (in the demo, you may have switched people).' : ''}
        />
        {state.snapshot ? (
          <View style={{ padding: 24 }}>
            <Button title="Go to Home" onPress={() => router.replace('/(tabs)')} />
          </View>
        ) : null}
      </View>
    )
  }

  const them = firstName(v.counterparty.name)
  const members = state.snapshot?.members ?? []
  const nameOf = (uid: string) => (uid === viewerId ? 'You' : members.find((m) => m.id === uid)?.fullName ?? v.counterparty.name)
  const lenderMember = members.find((m) => m.id === v.loan.lenderId)

  const act = async (fn: () => Promise<unknown>, close = true) => {
    setBusy(true)
    setError(null)
    try {
      await fn()
      if (close) setSheet(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.')
    } finally {
      setBusy(false)
    }
  }

  const open = !isClosed(v.status) && v.loan.agreement === 'accepted'
  const amountColor = v.role === 'lender' ? theme.colors.success : theme.colors.amber
  const pendingFromThem = v.payments.filter((p) => p.status === 'pending' && p.loggedBy !== viewerId)

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ title: directionLabel(v) }} />
      <DemoBar />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {/* Header */}
        <View style={styles.header}>
          <Avatar name={v.counterparty.name} size={52} />
          <View style={{ flex: 1 }}>
            <Text style={styles.name}>{v.counterparty.name}</Text>
            <Text style={styles.direction}>
              {directionLabel(v)} {formatCents(v.amountCents)}
              {v.loan.description ? ` · ${v.loan.description}` : ''}
            </Text>
            <View style={styles.badges}>
              <StatusBadge status={v.status} />
              {v.loan.disputed ? <StatusBadge status={v.status} disputed /> : null}
              {v.loan.agreement === 'pending' ? (
                <Text style={styles.joinNote}>{v.isCreator ? 'Not confirmed yet' : 'Needs your OK'}</Text>
              ) : null}
            </View>
          </View>
        </View>

        <ErrorText>{sheet ? null : error}</ErrorText>

        {/* Agreement state */}
        {v.loan.agreement === 'pending' && v.isCreator ? (
          <Banner tone="info" title={`Waiting for ${them} to accept`}
            actions={
              <>
                {v.loan.inviteToken ? (
                  <SmallButton
                    title="Share invite"
                    onPress={async () => {
                      const msg = `Hey ${them}, can you confirm our ${formatCents(v.amountCents)} on IOWho? ${inviteUrl(v.loan.inviteToken!)}`
                      try {
                        await Share.share({ message: msg })
                      } catch {
                        await Clipboard.setStringAsync(msg)
                        app.toast('Invite copied.')
                      }
                    }}
                  />
                ) : null}
                {isDemo && v.loan.inviteToken ? (
                  <SmallButton title="Open invite" variant="outline" onPress={() => router.push(`/invite/${v.loan.inviteToken}`)} />
                ) : null}
                <SmallButton title="Withdraw" variant="ghost" onPress={() => setSheet('cancel')} />
              </>
            }>
            {v.loan.inviteToken
              ? `${them} hasn’t joined yet. Send them the invite link. Until then this is your private record.`
              : `${them} is on IOWho? and has it in their Needs you list.`}
          </Banner>
        ) : null}

        {v.loan.agreement === 'pending' && !v.isCreator ? (
          <Banner tone="warn" title={`${them} added this loan with you`}
            actions={
              <>
                <SmallButton title="Looks right" disabled={busy} onPress={() => act(() => app.respondToLoan(v.loan.id, true), false)} />
                <SmallButton title="This isn’t right" variant="outline" onPress={() => setSheet('decline')} />
              </>
            }>
            {`${v.role === 'borrower' ? `${them} says you borrowed` : `${them} says you lent them`} ${formatCents(v.amountCents)}${v.loan.dueDate ? `, to be paid back by ${shortDate(v.loan.dueDate)}` : ''}. Nothing counts until you confirm.`}
          </Banner>
        ) : null}

        {v.loan.agreement === 'declined' ? (
          <Banner tone="bad" title={v.isCreator ? `${them} said this isn’t right` : 'You declined this loan'}
            actions={v.isCreator ? <SmallButton title="Send again" disabled={busy} onPress={() => act(() => app.resendLoan(v.loan.id), false)} /> : undefined}>
            {v.loan.declineReason ? `“${v.loan.declineReason}”` : 'No reason given.'}
          </Banner>
        ) : null}

        {v.loan.agreement === 'cancelled' ? (
          <Banner tone="info" title="Withdrawn">{`${v.isCreator ? 'You' : them} withdrew this loan before it was accepted.`}</Banner>
        ) : null}

        {v.loan.disputed ? (
          <Banner tone="warn" title={v.loan.disputedBy === viewerId ? 'You flagged a problem' : `${them} flagged a problem`}
            actions={<SmallButton title="Mark as sorted" variant="outline" disabled={busy} onPress={() => act(() => app.setDispute(v.loan.id, false), false)} />}>
            {v.loan.disputeReason ? `“${v.loan.disputeReason}” Talk it through, then mark it as sorted. The balance doesn’t change while it’s flagged.` : ''}
          </Banner>
        ) : null}

        {v.openProposal ? (
          v.openProposal.proposedBy === viewerId ? (
            <Banner tone="info" title={`Waiting for ${them} to answer your request`}
              actions={<SmallButton title="Withdraw request" variant="ghost" disabled={busy} onPress={() => act(() => app.withdrawProposal(v.openProposal!.id), false)} />}>
              {describeProposal(v.openProposal)}
            </Banner>
          ) : (
            <Banner tone="warn" title={`${them} asked to change the terms`}
              actions={
                <>
                  <SmallButton title="Accept" disabled={busy} onPress={() => act(() => app.respondProposal(v.openProposal!.id, true), false)} />
                  <SmallButton title="Decline" variant="outline" disabled={busy} onPress={() => act(() => app.respondProposal(v.openProposal!.id, false), false)} />
                </>
              }>
              {describeProposal(v.openProposal)}
            </Banner>
          )
        ) : null}

        {/* Balance (not shown for loans that never went ahead) */}
        {v.status === 'declined' || v.status === 'cancelled' ? null : (
        <View style={styles.balanceCard}>
          <ProgressRing value={v.progressPct} size={120} label={v.status === 'forgiven' ? 'Settled' : 'Repaid'} color={amountColor} />
          <View style={styles.metrics}>
            <Metric label="Amount" value={formatCents(v.amountCents)} />
            <Metric label="Paid (confirmed)" value={formatCents(v.confirmedCents)} />
            {v.forgivenCents ? <Metric label="Forgiven" value={formatCents(v.forgivenCents)} /> : null}
            <Metric
              label={v.role === 'lender' ? `${them} still owes` : 'You still owe'}
              value={formatCents(v.outstandingCents)}
              color={v.outstandingCents ? amountColor : theme.colors.inkMuted}
              big
            />
            {v.pendingCents ? (
              <Text style={styles.pendingNote}>
                {formatCents(v.pendingCents)} {v.role === 'lender' ? `reported by ${them}, waiting for you to confirm` : `waiting for ${them} to confirm`}
              </Text>
            ) : null}
            <Text style={styles.dueLine}>
              {v.loan.dueDate
                ? `${v.status === 'overdue' ? 'Was due' : 'Due'} ${shortDate(v.loan.dueDate)}`
                : 'No due date'}
            </Text>
          </View>
        </View>
        )}

        {/* Actions for your role */}
        {v.can.logPayment || v.can.nudge || v.can.propose || v.can.forgive || v.can.dispute ? (
          <View style={styles.actions}>
            {v.can.logPayment ? (
              <ActionButton
                icon={<CircleDollarSign size={20} color={theme.colors.white} />}
                label={v.role === 'lender' ? 'Record money received' : 'I paid'}
                primary
                onPress={() => setSheet('pay')}
              />
            ) : null}
            {v.can.nudge || (v.role === 'lender' && open) ? (
              <ActionButton
                icon={<BellRing size={20} color={theme.colors.primaryDark} />}
                label={v.can.nudge ? `Remind ${them}` : `Next reminder ${shortDate(v.can.nudgeAvailableOn ?? todayISO())}`}
                disabled={!v.can.nudge}
                onPress={() => setSheet('nudge')}
              />
            ) : null}
            {v.can.propose ? (
              <ActionButton
                icon={<CalendarClock size={20} color={theme.colors.primaryDark} />}
                label={v.role === 'borrower' ? 'Ask for more time' : 'Change terms'}
                onPress={() => setSheet('propose')}
              />
            ) : null}
            {v.can.forgive ? (
              <ActionButton icon={<Gift size={20} color={theme.colors.primaryDark} />} label="Forgive the rest" onPress={() => setSheet('forgive')} />
            ) : null}
            {v.can.dispute ? (
              <ActionButton icon={<Flag size={20} color={theme.colors.primaryDark} />} label="Flag a problem" onPress={() => setSheet('dispute')} />
            ) : null}
          </View>
        ) : null}

        {v.role === 'borrower' && open && v.outstandingCents > 0 ? <PayLinks lender={lenderMember} amountCents={v.roomCents} note={v.loan.description} /> : null}

        {/* Payments */}
        {(v.status === 'declined' || v.status === 'cancelled') && !v.payments.length ? null : (
        <View style={styles.section}>
          <SectionHeader
            title="Payments"
            subtitle={v.payments.length ? 'Each one counts after the person who received it confirms' : 'No payments yet'}
          />
          {v.payments.map((p) => (
            <PaymentRow
              key={p.id}
              p={p}
              who={nameOf(p.loggedBy)}
              canAnswer={v.role === 'lender' && p.status === 'pending' && p.loggedBy !== viewerId}
              busy={busy}
              onConfirm={() => act(() => app.respondPayment(p.id, true), false)}
              onReject={() => {
                setRejecting(p)
                setSheet('reject')
              }}
              them={them}
              mine={p.loggedBy === viewerId}
            />
          ))}
          {pendingFromThem.length > 1 ? (
            <Text style={styles.hint}>{pendingFromThem.length} payments are waiting for your answer.</Text>
          ) : null}
        </View>
        )}

        {/* Details */}
        <View style={styles.section}>
          <SectionHeader title="Details" />
          <Detail label="Lent by" value={v.role === 'lender' ? 'You' : v.counterparty.name} />
          <Detail label="Borrowed by" value={v.role === 'borrower' ? 'You' : v.counterparty.name} />
          <Detail label="Date of the loan" value={shortDate(v.loan.startDate)} />
          <Detail label="Pay back by" value={v.loan.dueDate ? shortDate(v.loan.dueDate) : 'No due date'} />
          <Detail label="Added by" value={v.isCreator ? 'You' : v.counterparty.name} />
          {v.lastNudge ? <Detail label="Last reminder" value={`${shortDate(v.lastNudge.createdAt.slice(0, 10))} (${v.lastNudge.tone})`} /> : null}
        </View>

        {v.lastNudge && v.role === 'borrower' ? (
          <View style={styles.quote}>
            <Text style={styles.quoteLabel}>Latest reminder from {them}</Text>
            <Text style={styles.quoteText}>{v.lastNudge.message}</Text>
          </View>
        ) : null}

        {/* Timeline */}
        <View style={styles.section}>
          <SectionHeader title="History" subtitle={`You and ${them} see the same history`} />
          {v.activity.map((a) => (
            <View key={a.id} style={styles.timelineRow}>
              <View style={styles.timelineDot} />
              <View style={{ flex: 1 }}>
                <Text style={styles.timelineText}>
                  <Text style={styles.timelineWho}>{nameOf(a.actorId)}</Text> {a.detail}
                </Text>
                <Text style={styles.timelineWhen}>
                  {shortDate(todayISO(new Date(a.createdAt)))} · {new Date(a.createdAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
                </Text>
              </View>
            </View>
          ))}
        </View>

        <View style={styles.footer}>
          <Banknote size={16} color={theme.colors.inkMuted} />
          <Text style={styles.footerText}>IOWho? records the agreement. It never moves money or verifies transfers.</Text>
        </View>
      </ScrollView>

      {/* Sheets */}
      <PaymentSheet key={'pay' + String(sheet === 'pay')} visible={sheet === 'pay'} v={v} them={them} busy={busy} error={error} onClose={() => { setSheet(null); setError(null) }}
        onSubmit={(input) => act(() => app.logPayment(v.loan.id, input, v.role === 'lender' ? 'Payment recorded.' : `Logged. ${them} will be asked to confirm it.`))} />
      <ProposeSheet key={'propose' + String(sheet === 'propose')} visible={sheet === 'propose'} v={v} them={them} busy={busy} error={error} onClose={() => { setSheet(null); setError(null) }}
        onSubmit={(input) => act(() => app.proposeChange(v.loan.id, input))} />
      <ReasonSheet key={'decline' + String(sheet === 'decline')} visible={sheet === 'decline'} title="What doesn’t look right?" subtitle={`${them} will see your note and can fix it and send it again.`}
        placeholder="e.g. It was $40, not $50" cta="Decline" optional busy={busy} error={error} onClose={() => { setSheet(null); setError(null) }}
        onSubmit={(reason) => act(() => app.respondToLoan(v.loan.id, false, reason))} />
      <ReasonSheet key={'reject' + String(sheet === 'reject')} visible={sheet === 'reject'} title={`Didn’t get ${rejecting ? formatCents(rejecting.amountCents) : 'it'}?`}
        subtitle={`${them} will see this. The balance stays the same.`} placeholder="e.g. Nothing came through on Venmo" cta="Mark as not received" optional
        busy={busy} error={error} onClose={() => { setSheet(null); setRejecting(null); setError(null) }}
        onSubmit={(reason) => act(async () => { if (rejecting) await app.respondPayment(rejecting.id, false, reason); setRejecting(null) })} />
      <ReasonSheet key={'dispute' + String(sheet === 'dispute')} visible={sheet === 'dispute'} title="Flag a problem" subtitle={`Say what’s off. ${them} sees it right away, and either of you can mark it as sorted.`}
        placeholder="e.g. I paid $50 that isn’t showing" cta="Flag it" busy={busy} error={error} onClose={() => { setSheet(null); setError(null) }}
        onSubmit={(reason) => act(() => app.setDispute(v.loan.id, true, reason))} />
      <NudgeSheet key={'nudge' + String(sheet === 'nudge')} visible={sheet === 'nudge'} v={v} myName={state.snapshot?.me.fullName ?? 'Me'} busy={busy} error={error}
        onClose={() => { setSheet(null); setError(null) }} onSubmit={(tone) => act(() => app.sendNudge(v.loan.id, tone))} />
      <ConfirmSheet key={'forgive' + String(sheet === 'forgive')} visible={sheet === 'forgive'} title={`Forgive the last ${formatCents(v.outstandingCents)}?`}
        body={`This closes the loan for both of you right away. ${them} will see that you forgave it. You can’t undo this.`}
        cta="Forgive it" busy={busy} error={error} onClose={() => { setSheet(null); setError(null) }} onConfirm={() => act(() => app.forgiveRest(v.loan.id))} />
      <ConfirmSheet key={'cancel' + String(sheet === 'cancel')} visible={sheet === 'cancel'} title="Withdraw this loan?" body={`${them} won’t be able to accept it anymore. You can add it again later.`}
        cta="Withdraw" busy={busy} error={error} onClose={() => { setSheet(null); setError(null) }} onConfirm={() => act(() => app.cancelLoan(v.loan.id))} />
    </View>
  )
}

// ---------------------------------------------------------------- pieces

function Metric({ label, value, color, big }: { label: string; value: string; color?: string; big?: boolean }) {
  return (
    <View style={styles.metric}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={[styles.metricValue, big && styles.metricBig, color ? { color } : null]}>{value}</Text>
    </View>
  )
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.detail}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={styles.detailValue}>{value}</Text>
    </View>
  )
}

function ActionButton({ icon, label, onPress, primary, disabled }: { icon: ReactNode; label: string; onPress: () => void; primary?: boolean; disabled?: boolean }) {
  return (
    <Pressable
      onPress={disabled ? undefined : onPress}
      disabled={disabled}
      accessibilityRole="button"
      style={({ pressed }) => [styles.action, primary && styles.actionPrimary, (pressed || disabled) && { opacity: 0.55 }]}>
      {icon}
      <Text style={[styles.actionText, primary && { color: theme.colors.white }]}>{label}</Text>
    </Pressable>
  )
}

function PaymentRow({
  p, who, canAnswer, busy, onConfirm, onReject, them, mine,
}: {
  p: PaymentRecord; who: string; canAnswer: boolean; busy: boolean; onConfirm: () => void; onReject: () => void; them: string; mine: boolean
}) {
  const statusText =
    p.status === 'confirmed'
      ? p.respondedBy ? 'Confirmed' : 'Counted (logged by the lender)'
      : p.status === 'pending'
        ? mine ? `Waiting for ${them} to confirm` : 'Waiting for your OK'
        : `Not received${p.rejectReason ? `: “${p.rejectReason}”` : ''}`
  const color = p.status === 'confirmed' ? theme.colors.success : p.status === 'pending' ? theme.colors.amber : theme.colors.red
  return (
    <View style={styles.payment}>
      <View style={styles.paymentTop}>
        <Text style={[styles.paymentAmount, p.status === 'rejected' && styles.struck]}>{formatCents(p.amountCents)}</Text>
        <Text style={styles.paymentMeta}>
          {shortDate(p.paidOn)}
          {p.method ? ` · ${methodLabel(p.method)}` : ''} · logged by {who}
        </Text>
      </View>
      {p.note ? <Text style={styles.paymentNote}>“{p.note}”</Text> : null}
      <Text style={[styles.paymentStatus, { color }]}>{statusText}</Text>
      {canAnswer ? (
        <View style={styles.paymentActions}>
          <SmallButton title="Got it" disabled={busy} onPress={onConfirm} />
          <SmallButton title="Didn’t get it" variant="outline" disabled={busy} onPress={onReject} />
        </View>
      ) : null}
    </View>
  )
}

function PayLinks({ lender, amountCents, note }: { lender?: Member; amountCents: number; note?: string }) {
  if (!lender || amountCents <= 0) return null
  const amt = (amountCents / 100).toFixed(2)
  const memo = encodeURIComponent(note ? `IOWho? – ${note}` : 'IOWho?')
  const links: { label: string; url: string }[] = []
  if (lender.venmo) links.push({ label: 'Venmo', url: `https://venmo.com/${lender.venmo.replace(/^@/, '')}?txn=pay&amount=${amt}&note=${memo}` })
  if (lender.cashapp) links.push({ label: 'Cash App', url: `https://cash.app/${lender.cashapp.startsWith('$') ? lender.cashapp : `$${lender.cashapp}`}/${amt}` })
  if (lender.paypal) links.push({ label: 'PayPal', url: `https://paypal.me/${lender.paypal.replace(/^@/, '')}/${amt}USD` })
  if (!links.length) return null
  return (
    <View style={styles.payLinks}>
      <Text style={styles.payLinksTitle}>Pay {firstName(lender.fullName)} with</Text>
      <View style={styles.payLinksRow}>
        {links.map((l) => (
          <SmallButton key={l.label} title={l.label} variant="outline" onPress={() => Linking.openURL(l.url)} />
        ))}
      </View>
      <Text style={styles.payLinksNote}>Opens the app with {formatCents(amountCents)} filled in. Come back and tap “I paid” after.</Text>
    </View>
  )
}

// ---------------------------------------------------------------- sheets

function PaymentSheet({ visible, v, them, busy, error, onClose, onSubmit }: {
  visible: boolean; v: LoanView; them: string; busy: boolean; error: string | null; onClose: () => void
  onSubmit: (input: { amountCents: number; paidOn: string; method?: PaymentMethod; note?: string }) => void
}) {
  const [amount, setAmount] = useState('')
  const [paidOn, setPaidOn] = useState(todayISO())
  const [method, setMethod] = useState<PaymentMethod>('cash')
  const [note, setNote] = useState('')
  const isLender = v.role === 'lender'
  return (
    <Sheet visible={visible} onClose={onClose}
      title={isLender ? `Money you got from ${them}` : `What you paid ${them}`}
      subtitle={isLender ? 'This counts right away, since you’re the one who received it.' : `${them} will be asked to confirm it. It counts once they do.`}>
      <Input label="Amount ($)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0.00" />
      <ChipGroup
        options={[
          { value: 'all', label: `All of it (${formatCents(v.roomCents)})` },
          ...(v.roomCents >= 200 ? [{ value: 'half', label: `Half (${formatCents(Math.round(v.roomCents / 2))})` }] : []),
        ]}
        value={null}
        onChange={(x) => setAmount(((x === 'all' ? v.roomCents : Math.round(v.roomCents / 2)) / 100).toFixed(2))}
        style={{ marginTop: -8, marginBottom: 14 }}
      />
      <DateField label="Date paid" value={paidOn} onChange={setPaidOn} quick="past" />
      <FieldLabel>How?</FieldLabel>
      <ChipGroup options={METHODS} value={method} onChange={setMethod} style={{ marginBottom: 14 }} />
      <Input label="Note (optional)" value={note} onChangeText={setNote} placeholder="e.g. Venmo from Saturday" />
      <ErrorText>{error}</ErrorText>
      <Button title={isLender ? 'Record payment' : `Send to ${them} to confirm`} loading={busy}
        onPress={() => onSubmit({ amountCents: toCents(amount), paidOn, method, note: note.trim() || undefined })} />
    </Sheet>
  )
}

function ProposeSheet({ visible, v, them, busy, error, onClose, onSubmit }: {
  visible: boolean; v: LoanView; them: string; busy: boolean; error: string | null; onClose: () => void
  onSubmit: (input: { kind: 'due_date' | 'amount'; newDueDate?: string; newAmountCents?: number; message?: string }) => void
}) {
  const [kind, setKind] = useState<'due_date' | 'amount'>('due_date')
  const [due, setDue] = useState(v.loan.dueDate ?? '')
  const [amount, setAmount] = useState((v.amountCents / 100).toFixed(2))
  const [message, setMessage] = useState('')
  return (
    <Sheet visible={visible} onClose={onClose} title="Ask to change the terms" subtitle={`Nothing changes until ${them} accepts.`}>
      <ChipGroup options={[{ value: 'due_date', label: 'Due date' }, { value: 'amount', label: 'Amount' }]} value={kind} onChange={setKind} style={{ marginBottom: 16 }} />
      {kind === 'due_date' ? (
        <DateField label={`New due date${v.loan.dueDate ? ` (now ${shortDate(v.loan.dueDate)})` : ''}`} value={due} onChange={setDue} />
      ) : (
        <Input label={`New amount (now ${formatCents(v.amountCents)})`} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" />
      )}
      <Input label="Message (optional)" value={message} onChangeText={setMessage} placeholder="e.g. Payday moved to the 15th" />
      <ErrorText>{error}</ErrorText>
      <Button title={`Send to ${them}`} loading={busy}
        onPress={() => onSubmit(kind === 'due_date' ? { kind, newDueDate: due, message } : { kind, newAmountCents: toCents(amount), message })} />
    </Sheet>
  )
}

function NudgeSheet({ visible, v, myName, busy, error, onClose, onSubmit }: {
  visible: boolean; v: LoanView; myName: string; busy: boolean; error: string | null; onClose: () => void; onSubmit: (tone: ReminderTone) => void
}) {
  const [tone, setTone] = useState<ReminderTone>('friendly')
  const preview = nudgeMessage(tone, {
    borrowerName: v.counterparty.name,
    lenderName: myName,
    outstandingCents: v.outstandingCents,
    dueDate: v.loan.dueDate,
    description: v.loan.description,
    today: todayISO(),
  })
  return (
    <Sheet visible={visible} onClose={onClose} title={`Remind ${firstName(v.counterparty.name)}`} subtitle="One reminder per loan every 3 days, so it never turns into nagging.">
      <ChipGroup options={[{ value: 'friendly', label: 'Friendly' }, { value: 'direct', label: 'Direct' }, { value: 'playful', label: 'Playful' }]} value={tone} onChange={setTone} style={{ marginBottom: 14 }} />
      <View style={styles.quote}>
        <Text style={styles.quoteLabel}>They’ll see</Text>
        <Text style={styles.quoteText}>{preview}</Text>
      </View>
      <ErrorText>{error}</ErrorText>
      <Button title="Send reminder" loading={busy} onPress={() => onSubmit(tone)} />
    </Sheet>
  )
}

function ReasonSheet({ visible, title, subtitle, placeholder, cta, optional, busy, error, onClose, onSubmit }: {
  visible: boolean; title: string; subtitle: string; placeholder: string; cta: string; optional?: boolean
  busy: boolean; error: string | null; onClose: () => void; onSubmit: (reason: string) => void
}) {
  const [reason, setReason] = useState('')
  return (
    <Sheet visible={visible} onClose={onClose} title={title} subtitle={subtitle}>
      <Input label={optional ? 'Note (optional)' : 'What’s wrong?'} value={reason} onChangeText={setReason} placeholder={placeholder} multiline minHeight={90} />
      <ErrorText>{error}</ErrorText>
      <Button title={cta} variant="primary" loading={busy} onPress={() => onSubmit(reason)} />
    </Sheet>
  )
}

function ConfirmSheet({ visible, title, body, cta, busy, error, onClose, onConfirm }: {
  visible: boolean; title: string; body: string; cta: string; busy: boolean; error: string | null; onClose: () => void; onConfirm: () => void
}) {
  return (
    <Sheet visible={visible} onClose={onClose} title={title}>
      <Text style={styles.confirmBody}>{body}</Text>
      <ErrorText>{error}</ErrorText>
      <Button title={cta} loading={busy} onPress={onConfirm} />
      <View style={{ height: 8 }} />
      <Button title="Never mind" variant="ghost" onPress={onClose} />
    </Sheet>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.colors.background },
  content: { padding: 16, paddingBottom: 48, maxWidth: 720, width: '100%', alignSelf: 'center' },
  header: { flexDirection: 'row', gap: 14, alignItems: 'center', marginBottom: 16 },
  name: { fontSize: 22, fontWeight: '900', color: theme.colors.ink },
  direction: { fontSize: 14, color: theme.colors.inkSoft, marginTop: 2 },
  badges: { flexDirection: 'row', gap: 8, marginTop: 8, alignItems: 'center', flexWrap: 'wrap' },
  joinNote: { fontSize: 12, fontWeight: '700', color: theme.colors.inkMuted },
  balanceCard: {
    flexDirection: 'row',
    gap: 16,
    alignItems: 'center',
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.radius,
    padding: 16,
    marginBottom: 16,
    ...theme.shadow.soft,
  },
  metrics: { flex: 1, gap: 6 },
  metric: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 },
  metricLabel: { fontSize: 13, color: theme.colors.inkSoft, flexShrink: 1 },
  metricValue: { fontSize: 15, fontWeight: '800', color: theme.colors.ink },
  metricBig: { fontSize: 20, fontWeight: '900' },
  pendingNote: { fontSize: 12, color: theme.colors.amber, fontWeight: '700', lineHeight: 17 },
  dueLine: { fontSize: 12, color: theme.colors.inkMuted, marginTop: 2 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 18 },
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 14,
    backgroundColor: theme.colors.primarySoft,
  },
  actionPrimary: { backgroundColor: theme.colors.primary },
  actionText: { fontSize: 14, fontWeight: '800', color: theme.colors.primaryDark },
  payLinks: { backgroundColor: theme.colors.surfaceSoft, borderRadius: 14, padding: 14, marginBottom: 18 },
  payLinksTitle: { fontSize: 14, fontWeight: '800', color: theme.colors.ink, marginBottom: 8 },
  payLinksRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  payLinksNote: { fontSize: 12, color: theme.colors.inkSoft, marginTop: 8 },
  section: { marginBottom: 22 },
  hint: { fontSize: 12, color: theme.colors.inkMuted, marginTop: 4 },
  payment: { paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: theme.colors.borderSoft },
  paymentTop: { flexDirection: 'row', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' },
  paymentAmount: { fontSize: 16, fontWeight: '900', color: theme.colors.ink },
  struck: { textDecorationLine: 'line-through', color: theme.colors.inkMuted },
  paymentMeta: { fontSize: 12, color: theme.colors.inkSoft, flexShrink: 1 },
  paymentNote: { fontSize: 13, color: theme.colors.inkSoft, marginTop: 4, fontStyle: 'italic' },
  paymentStatus: { fontSize: 12, fontWeight: '800', marginTop: 4 },
  paymentActions: { flexDirection: 'row', gap: 8, marginTop: 10 },
  detail: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: theme.colors.borderSoft },
  detailLabel: { fontSize: 14, color: theme.colors.inkSoft },
  detailValue: { fontSize: 14, fontWeight: '700', color: theme.colors.ink },
  quote: { backgroundColor: theme.colors.surfaceSoft, borderRadius: 12, padding: 14, marginBottom: 16 },
  quoteLabel: { fontSize: 11, fontWeight: '800', color: theme.colors.inkMuted, textTransform: 'uppercase', letterSpacing: 0.4, marginBottom: 6 },
  quoteText: { fontSize: 14, color: theme.colors.ink, lineHeight: 21 },
  timelineRow: { flexDirection: 'row', gap: 12, paddingVertical: 8 },
  timelineDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: theme.colors.primary, marginTop: 6 },
  timelineText: { fontSize: 14, color: theme.colors.inkSoft, lineHeight: 20 },
  timelineWho: { fontWeight: '800', color: theme.colors.ink },
  timelineWhen: { fontSize: 12, color: theme.colors.inkMuted },
  footer: { flexDirection: 'row', gap: 8, alignItems: 'flex-start', padding: 14, borderRadius: 12, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface },
  footerText: { flex: 1, fontSize: 12, color: theme.colors.inkMuted, lineHeight: 18 },
  confirmBody: { fontSize: 15, color: theme.colors.inkSoft, lineHeight: 22, marginBottom: 16 },
})
