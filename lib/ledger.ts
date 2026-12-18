// The rules of a shared loan, in one place. Pure functions only: the demo
// store, the screens and the tests all use these, and supabase/migrations
// enforces the same rules on the server.
//
// Two rules hold everywhere:
//   1. Whoever RECEIVED the money confirms it. Lender-logged payments count at
//      once; borrower-logged payments wait for the lender.
//   2. Changes that cost you take effect at once (a lender forgiving the rest);
//      changes that help you need the other side (new due date, new amount).

import type {
  ActivityRecord,
  Cents,
  LoanRecord,
  LoanStatus,
  Member,
  NudgeRecord,
  PaymentRecord,
  ProposalRecord,
  ReminderTone,
  Role,
  Snapshot,
} from '@/types/app'

export const NUDGE_COOLDOWN_DAYS = 3
export const INVITE_TTL_DAYS = 14

export class LedgerError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'LedgerError'
  }
}

// ---------------------------------------------------------------------------
// Money and dates
// ---------------------------------------------------------------------------

export function toCents(input: string | number): Cents {
  const n = typeof input === 'number' ? input : Number(String(input).replace(/[$,\s]/g, ''))
  if (!Number.isFinite(n)) return NaN
  return Math.round(n * 100)
}

export function formatCents(cents: Cents, opts: { sign?: boolean } = {}): string {
  const s = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(
    Math.abs(cents) / 100,
  )
  if (!opts.sign || cents === 0) return cents < 0 ? `-${s}` : s
  return cents > 0 ? `+${s}` : `-${s}`
}

/** Today as YYYY-MM-DD in local time. */
export function todayISO(now: Date = new Date()): string {
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d + days))
  return dt.toISOString().slice(0, 10)
}

export function daysBetween(fromISO: string, toISO: string): number {
  const a = Date.parse(`${fromISO}T00:00:00Z`)
  const b = Date.parse(`${toISO}T00:00:00Z`)
  return Math.round((b - a) / 86_400_000)
}

export function isValidISODate(s: string | undefined): s is string {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const [y, m, d] = s.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
}

// ---------------------------------------------------------------------------
// Roles and balances
// ---------------------------------------------------------------------------

export function otherRole(role: Role): Role {
  return role === 'lender' ? 'borrower' : 'lender'
}

/** The viewer's role on a loan, or null if they aren't on it. */
export function roleOf(loan: LoanRecord, userId: string): Role | null {
  if (loan.lenderId === userId) return 'lender'
  if (loan.borrowerId === userId) return 'borrower'
  if (loan.createdBy === userId) return loan.creatorRole
  return null
}

export function seatOf(loan: LoanRecord, role: Role): string | null {
  return role === 'lender' ? loan.lenderId : loan.borrowerId
}

export interface Balances {
  amountCents: Cents
  confirmedCents: Cents
  pendingCents: Cents
  forgivenCents: Cents
  outstandingCents: Cents
  /** Outstanding minus pending — the most a new payment may be. */
  roomCents: Cents
  progressPct: number
}

export function balances(loan: LoanRecord, payments: PaymentRecord[]): Balances {
  const mine = payments.filter((p) => p.loanId === loan.id)
  const confirmedCents = mine.filter((p) => p.status === 'confirmed').reduce((s, p) => s + p.amountCents, 0)
  const pendingCents = mine.filter((p) => p.status === 'pending').reduce((s, p) => s + p.amountCents, 0)
  const forgivenCents = loan.forgivenCents
  const outstandingCents = Math.max(0, loan.amountCents - confirmedCents - forgivenCents)
  const roomCents = Math.max(0, outstandingCents - pendingCents)
  const progressPct = loan.amountCents
    ? Math.min(100, Math.round(((confirmedCents + forgivenCents) / loan.amountCents) * 100))
    : 0
  return { amountCents: loan.amountCents, confirmedCents, pendingCents, forgivenCents, outstandingCents, roomCents, progressPct }
}

export function statusOf(loan: LoanRecord, b: Balances, today: string): LoanStatus {
  if (loan.agreement === 'cancelled') return 'cancelled'
  if (loan.agreement === 'declined') return 'declined'
  if (b.outstandingCents === 0) return loan.forgivenCents > 0 ? 'forgiven' : 'paid-in-full'
  if (loan.agreement === 'pending') return 'pending'
  if (loan.dueDate && loan.dueDate < today) return 'overdue'
  if (b.confirmedCents > 0) return 'partially-paid'
  return 'active'
}

export function isClosed(status: LoanStatus): boolean {
  return status === 'paid-in-full' || status === 'forgiven' || status === 'cancelled' || status === 'declined'
}

export function isOpen(status: LoanStatus): boolean {
  return status === 'active' || status === 'partially-paid' || status === 'overdue'
}

// ---------------------------------------------------------------------------
// The viewer's side of a loan
// ---------------------------------------------------------------------------

export interface Counterparty {
  id: string | null
  name: string
  joined: boolean
}

export interface LoanView extends Balances {
  loan: LoanRecord
  role: Role
  isCreator: boolean
  status: LoanStatus
  counterparty: Counterparty
  payments: PaymentRecord[] // newest first
  openProposal?: ProposalRecord
  lastNudge?: NudgeRecord
  activity: ActivityRecord[] // newest first
  /** Whose move it is, if anyone's. */
  waitingOn: 'you' | 'them' | null
  waitingLabel?: string
  can: Permissions
}

export interface Permissions {
  respondToInvite: boolean
  cancel: boolean
  logPayment: boolean
  propose: boolean
  forgive: boolean
  dispute: boolean
  resolveDispute: boolean
  nudge: boolean
  nudgeAvailableOn?: string
}

export function nameOf(members: Member[], id: string | null | undefined, fallback = 'Someone'): string {
  if (!id) return fallback
  return members.find((m) => m.id === id)?.fullName ?? fallback
}

export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || name
}

export function buildLoanView(snap: Snapshot, loan: LoanRecord, viewerId: string, today: string): LoanView | null {
  const role = roleOf(loan, viewerId)
  if (!role) return null
  const b = balances(loan, snap.payments)
  const status = statusOf(loan, b, today)
  const otherId = seatOf(loan, otherRole(role))
  const isCreator = loan.createdBy === viewerId
  const counterpartyName = otherId ? nameOf(snap.members, otherId, loan.counterpartyName) : loan.counterpartyName
  const counterparty: Counterparty = {
    id: otherId,
    name: counterpartyName,
    joined: Boolean(otherId) && loan.agreement === 'accepted',
  }
  const payments = snap.payments
    .filter((p) => p.loanId === loan.id)
    .sort((x, y) => (y.paidOn + y.createdAt).localeCompare(x.paidOn + x.createdAt))
  const openProposal = snap.proposals.find((p) => p.loanId === loan.id && p.status === 'open')
  const lastNudge = snap.nudges
    .filter((n) => n.loanId === loan.id)
    .sort((x, y) => y.createdAt.localeCompare(x.createdAt))[0]
  const activity = snap.activity
    .filter((a) => a.loanId === loan.id)
    .sort((x, y) => y.createdAt.localeCompare(x.createdAt))

  const accepted = loan.agreement === 'accepted'
  const open = isOpen(status)
  // Cooldown only applies to the lender, counted from their own last nudge.
  const lastByLender = role === 'lender'
    ? snap.nudges
        .filter((n) => n.loanId === loan.id && n.sentBy === viewerId)
        .sort((x, y) => y.createdAt.localeCompare(x.createdAt))[0]
    : undefined
  const nudgeAvailableOn = lastByLender
    ? addDays(todayISO(new Date(lastByLender.createdAt)), NUDGE_COOLDOWN_DAYS)
    : undefined

  const can: Permissions = {
    respondToInvite: loan.agreement === 'pending' && !isCreator,
    cancel: loan.agreement === 'pending' && isCreator,
    // While pending, only the creator logs (a private record until the other
    // side joins). Payments need room left on the balance.
    logPayment: (accepted ? open : loan.agreement === 'pending' && isCreator) && b.roomCents > 0,
    propose: accepted && open && !openProposal,
    forgive: accepted && open && role === 'lender',
    dispute: accepted && !loan.disputed && !isClosed(status),
    resolveDispute: loan.disputed,
    nudge:
      accepted &&
      open &&
      role === 'lender' &&
      (!nudgeAvailableOn || nudgeAvailableOn <= today),
    nudgeAvailableOn: nudgeAvailableOn && nudgeAvailableOn > today ? nudgeAvailableOn : undefined,
  }

  const view: LoanView = {
    ...b,
    loan,
    role,
    isCreator,
    status,
    counterparty,
    payments,
    openProposal,
    lastNudge,
    activity,
    waitingOn: null,
    can,
  }
  const w = waitingFor(view, viewerId)
  view.waitingOn = w.on
  view.waitingLabel = w.label
  return view
}

function waitingFor(v: LoanView, viewerId: string): { on: 'you' | 'them' | null; label?: string } {
  const them = firstName(v.counterparty.name)
  const { loan } = v
  if (loan.agreement === 'pending') {
    return v.isCreator
      ? { on: 'them', label: `Waiting for ${them} to accept` }
      : { on: 'you', label: `${them} wants you to confirm this loan` }
  }
  if (isClosed(v.status)) return { on: null }
  const toConfirm = v.payments.filter((p) => p.status === 'pending')
  if (toConfirm.length) {
    return v.role === 'lender'
      ? { on: 'you', label: `Confirm ${formatCents(toConfirm.reduce((s, p) => s + p.amountCents, 0))} from ${them}` }
      : { on: 'them', label: `Waiting for ${them} to confirm your payment` }
  }
  if (v.openProposal) {
    return v.openProposal.proposedBy === viewerId
      ? { on: 'them', label: `Waiting for ${them} to answer your request` }
      : { on: 'you', label: `${them} asked to change the terms` }
  }
  if (loan.disputed) {
    return loan.disputedBy === viewerId
      ? { on: 'them', label: 'You flagged a problem' }
      : { on: 'you', label: `${them} flagged a problem` }
  }
  return { on: null }
}

// ---------------------------------------------------------------------------
// "Needs you" inbox
// ---------------------------------------------------------------------------

export type NeedKind = 'invite' | 'confirm_payment' | 'proposal' | 'dispute'

export interface NeedItem {
  key: string
  kind: NeedKind
  loanId: string
  paymentId?: string
  proposalId?: string
  title: string
  subtitle: string
  amountCents?: Cents
}

export function needsFor(views: LoanView[], viewerId: string): NeedItem[] {
  const items: NeedItem[] = []
  for (const v of views) {
    const them = v.counterparty.name
    if (v.can.respondToInvite) {
      items.push({
        key: `invite-${v.loan.id}`,
        kind: 'invite',
        loanId: v.loan.id,
        title: `${them} added a loan with you`,
        subtitle: v.role === 'borrower'
          ? `Says you borrowed ${formatCents(v.amountCents)}. Is that right?`
          : `Says you lent ${formatCents(v.amountCents)}. Is that right?`,
        amountCents: v.amountCents,
      })
      continue
    }
    if (v.role === 'lender') {
      for (const p of v.payments) {
        if (p.status === 'pending' && p.loggedBy !== viewerId) {
          items.push({
            key: `pay-${p.id}`,
            kind: 'confirm_payment',
            loanId: v.loan.id,
            paymentId: p.id,
            title: `Did ${firstName(them)} pay you ${formatCents(p.amountCents)}?`,
            subtitle: `${firstName(them)} says they paid on ${shortDate(p.paidOn)}${p.method ? ` by ${methodLabel(p.method)}` : ''}.`,
            amountCents: p.amountCents,
          })
        }
      }
    }
    if (v.openProposal && v.openProposal.proposedBy !== viewerId) {
      items.push({
        key: `prop-${v.openProposal.id}`,
        kind: 'proposal',
        loanId: v.loan.id,
        proposalId: v.openProposal.id,
        title: `${firstName(them)} asked to change the terms`,
        subtitle: describeProposal(v.openProposal),
      })
    }
    if (v.loan.disputed && v.loan.disputedBy !== viewerId) {
      items.push({
        key: `dispute-${v.loan.id}`,
        kind: 'dispute',
        loanId: v.loan.id,
        title: `${firstName(them)} flagged a problem`,
        subtitle: v.loan.disputeReason ? `“${v.loan.disputeReason}”` : 'Open the loan to sort it out.',
      })
    }
  }
  return items
}

// ---------------------------------------------------------------------------
// Totals
// ---------------------------------------------------------------------------

export interface Totals {
  owedToYouCents: Cents
  youOweCents: Cents
  netCents: Cents
  pendingInCents: Cents // borrowers say they paid you, unconfirmed
  pendingOutCents: Cents // you say you paid, unconfirmed
  openCount: number
}

export function totalsFor(views: LoanView[]): Totals {
  let owedToYouCents = 0
  let youOweCents = 0
  let pendingInCents = 0
  let pendingOutCents = 0
  let openCount = 0
  for (const v of views) {
    if (!isOpen(v.status)) continue
    openCount++
    if (v.role === 'lender') {
      owedToYouCents += v.outstandingCents
      pendingInCents += v.pendingCents
    } else {
      youOweCents += v.outstandingCents
      pendingOutCents += v.pendingCents
    }
  }
  return { owedToYouCents, youOweCents, netCents: owedToYouCents - youOweCents, pendingInCents, pendingOutCents, openCount }
}

export interface PersonSummary {
  key: string // member id, or "name:<name>" for people who haven't joined
  memberId: string | null
  name: string
  joined: boolean
  owedToYouCents: Cents
  youOweCents: Cents
  netCents: Cents
  loanCount: number
  openCount: number
  /** Loans still waiting for one side to accept. */
  pendingCount: number
  pendingCents: Cents
}

export function peopleFrom(views: LoanView[]): PersonSummary[] {
  const map = new Map<string, PersonSummary>()
  for (const v of views) {
    if (v.status === 'cancelled' || v.status === 'declined') continue
    const key = v.counterparty.id ?? `name:${v.counterparty.name.toLowerCase()}`
    const p = map.get(key) ?? {
      key,
      memberId: v.counterparty.id,
      name: v.counterparty.name,
      joined: false,
      owedToYouCents: 0,
      youOweCents: 0,
      netCents: 0,
      loanCount: 0,
      openCount: 0,
      pendingCount: 0,
      pendingCents: 0,
    }
    p.loanCount++
    p.joined = p.joined || v.counterparty.joined
    if (isOpen(v.status)) {
      p.openCount++
      if (v.role === 'lender') p.owedToYouCents += v.outstandingCents
      else p.youOweCents += v.outstandingCents
    }
    if (v.status === 'pending') {
      p.pendingCount++
      p.pendingCents += v.amountCents
    }
    p.netCents = p.owedToYouCents - p.youOweCents
    map.set(key, p)
  }
  return [...map.values()].sort((a, b) => Math.abs(b.netCents) - Math.abs(a.netCents) || a.name.localeCompare(b.name))
}

// ---------------------------------------------------------------------------
// Rule checks used by every data backend before writing
// ---------------------------------------------------------------------------

export function assertNewLoan(input: {
  counterpartyName: string
  amountCents: Cents
  startDate: string
  dueDate?: string
}): void {
  if (!input.counterpartyName.trim()) throw new LedgerError('Add the other person’s name.')
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) throw new LedgerError('Enter an amount above $0.')
  if (input.amountCents > 100_000_000) throw new LedgerError('That amount is too large for IOWho?.')
  if (!isValidISODate(input.startDate)) throw new LedgerError('Pick a start date (YYYY-MM-DD).')
  if (input.dueDate !== undefined && input.dueDate !== '') {
    if (!isValidISODate(input.dueDate)) throw new LedgerError('The due date should look like YYYY-MM-DD.')
    if (input.dueDate < input.startDate) throw new LedgerError('The due date can’t be before the start date.')
  }
}

export function assertCanLogPayment(v: LoanView, amountCents: Cents, paidOn: string): void {
  if (!v.can.logPayment) {
    if (v.loan.agreement === 'pending' && !v.isCreator) throw new LedgerError('Accept the loan before logging payments.')
    if (v.roomCents <= 0 && v.pendingCents > 0) throw new LedgerError('The rest of the balance is already waiting to be confirmed.')
    throw new LedgerError('Payments can’t be added to this loan.')
  }
  if (!Number.isInteger(amountCents) || amountCents <= 0) throw new LedgerError('Enter an amount above $0.')
  if (amountCents > v.roomCents) {
    throw new LedgerError(
      v.pendingCents > 0
        ? `That’s more than what’s left. ${formatCents(v.roomCents)} can still be logged (${formatCents(v.pendingCents)} is waiting to be confirmed).`
        : `That’s more than what’s left (${formatCents(v.roomCents)}).`,
    )
  }
  if (!isValidISODate(paidOn)) throw new LedgerError('Pick the payment date (YYYY-MM-DD).')
}

/** A payment counts at once only when the person who received it logs it. */
export function initialPaymentStatus(role: Role): 'confirmed' | 'pending' {
  return role === 'lender' ? 'confirmed' : 'pending'
}

export function assertCanRespondToPayment(v: LoanView, p: PaymentRecord, viewerId: string): void {
  if (v.role !== 'lender') throw new LedgerError('Only the person who received the money can confirm it.')
  if (p.loggedBy === viewerId) throw new LedgerError('You can’t confirm your own entry.')
  if (p.status !== 'pending') throw new LedgerError('This payment has already been answered.')
}

export function assertCanPropose(v: LoanView, kind: 'due_date' | 'amount', newDueDate?: string, newAmountCents?: Cents): void {
  if (!v.can.propose) {
    if (v.openProposal) throw new LedgerError('There’s already a request waiting on this loan.')
    throw new LedgerError('This loan can’t be changed right now.')
  }
  if (kind === 'due_date') {
    if (!isValidISODate(newDueDate)) throw new LedgerError('Pick the new due date (YYYY-MM-DD).')
    if (newDueDate === v.loan.dueDate) throw new LedgerError('That’s already the due date.')
    if (newDueDate < v.loan.startDate) throw new LedgerError('The due date can’t be before the start date.')
  } else {
    if (!Number.isInteger(newAmountCents) || (newAmountCents ?? 0) <= 0) throw new LedgerError('Enter a new amount above $0.')
    if (newAmountCents === v.loan.amountCents) throw new LedgerError('That’s already the amount.')
    const floor = v.confirmedCents + v.pendingCents + v.forgivenCents
    if ((newAmountCents ?? 0) < floor) {
      throw new LedgerError(`The amount can’t go below what’s already been paid or logged (${formatCents(floor)}).`)
    }
  }
}

export function assertCanRespondToProposal(p: ProposalRecord, viewerId: string): void {
  if (p.status !== 'open') throw new LedgerError('This request has already been answered.')
  if (p.proposedBy === viewerId) throw new LedgerError('You can’t answer your own request.')
}

/** Fields that change on the loan when a proposal is accepted. */
export function applyProposal(loan: LoanRecord, p: ProposalRecord): Partial<LoanRecord> {
  if (p.kind === 'due_date') return { dueDate: p.newDueDate }
  return { amountCents: p.newAmountCents ?? loan.amountCents }
}

export function describeProposal(p: ProposalRecord): string {
  const msg = p.message ? ` “${p.message}”` : ''
  if (p.kind === 'due_date') return `New due date: ${shortDate(p.newDueDate!)}.${msg}`
  return `New amount: ${formatCents(p.newAmountCents ?? 0)}.${msg}`
}

// ---------------------------------------------------------------------------
// Nudges
// ---------------------------------------------------------------------------

export function nudgeMessage(
  tone: ReminderTone,
  args: { borrowerName: string; lenderName: string; outstandingCents: Cents; dueDate?: string; description?: string; today: string },
): string {
  const who = firstName(args.borrowerName)
  const me = firstName(args.lenderName)
  const amt = formatCents(args.outstandingCents)
  const what = args.description ? ` for ${args.description.toLowerCase()}` : ''
  const when = args.dueDate
    ? args.dueDate < args.today
      ? ` It was due ${shortDate(args.dueDate)}.`
      : ` It’s due ${shortDate(args.dueDate)}.`
    : ''
  switch (tone) {
    case 'direct':
      return `Hi ${who}, ${amt} is still open${what}.${when} Can you let me know when you’ll pay it? — ${me}`
    case 'playful':
      return `Knock knock, ${who}! It’s the ${amt}${what}. 👋${when} No rush, just keeping our tab honest. — ${me}`
    default:
      return `Hey ${who}! Friendly reminder about the ${amt}${what}.${when} Whenever you can. Thanks! — ${me}`
  }
}

// ---------------------------------------------------------------------------
// Labels
// ---------------------------------------------------------------------------

export function shortDate(iso: string): string {
  if (!isValidISODate(iso)) return iso
  const [y, m, d] = iso.split('-').map(Number)
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  const thisYear = new Date().getFullYear()
  return y === thisYear ? `${months[m - 1]} ${d}` : `${months[m - 1]} ${d}, ${y}`
}

export function methodLabel(m: string): string {
  const map: Record<string, string> = {
    cash: 'cash',
    'bank-transfer': 'bank transfer',
    venmo: 'Venmo',
    'cash-app': 'Cash App',
    zelle: 'Zelle',
    paypal: 'PayPal',
    check: 'check',
    other: 'other',
  }
  return map[m] ?? m
}

export function statusLabel(s: LoanStatus): string {
  const map: Record<LoanStatus, string> = {
    pending: 'Waiting',
    declined: 'Declined',
    cancelled: 'Cancelled',
    active: 'Active',
    'partially-paid': 'Partly paid',
    overdue: 'Overdue',
    'paid-in-full': 'Paid in full',
    forgiven: 'Forgiven',
  }
  return map[s]
}

/** "You lent Sam" / "Sam lent you" — always from the viewer's side. */
export function directionLabel(v: Pick<LoanView, 'role' | 'counterparty'>): string {
  const them = firstName(v.counterparty.name)
  return v.role === 'lender' ? `You lent ${them}` : `${them} lent you`
}

/** Invite link. On the web it uses the address the app is running on. */
export function inviteUrl(token: string, base?: string): string {
  const origin =
    base ??
    (typeof window !== 'undefined' && typeof window.location?.origin === 'string' && window.location.origin.startsWith('http')
      ? window.location.origin
      : 'https://iowho.howstud.io')
  return `${origin}/invite/${token}`
}

export function newToken(): string {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789'
  let out = ''
  for (let i = 0; i < 20; i++) out += chars[Math.floor(Math.random() * chars.length)]
  return out
}
