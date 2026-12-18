// Demo backend: the whole two-sided world kept in memory, so every flow works
// with no Supabase keys. Each person only ever "sees" the loans they're on,
// exactly like row-level security does in live mode.

import type {
  ActivityKind,
  ActivityRecord,
  InvitePreview,
  LoanRecord,
  Member,
  NewLoanInput,
  NewPaymentInput,
  NewProposalInput,
  NudgeRecord,
  PaymentRecord,
  ProposalRecord,
  ReminderTone,
  Snapshot,
} from '@/types/app'
import {
  LedgerError,
  addDays,
  applyProposal,
  assertCanLogPayment,
  assertCanPropose,
  assertCanRespondToPayment,
  assertCanRespondToProposal,
  assertNewLoan,
  balances,
  buildLoanView,
  firstName,
  formatCents,
  initialPaymentStatus,
  methodLabel,
  newToken,
  nudgeMessage,
  otherRole,
  roleOf,
  seatOf,
  shortDate,
  todayISO,
  type LoanView,
} from '@/lib/ledger'
import type { Repo } from './types'

export const DEMO_ME = 'u-me'

interface World {
  members: Member[]
  loans: LoanRecord[]
  payments: PaymentRecord[]
  proposals: ProposalRecord[]
  nudges: NudgeRecord[]
  activity: ActivityRecord[]
}

let seq = 0
function uid(prefix: string) {
  seq += 1
  return `${prefix}-${Date.now().toString(36)}${seq.toString(36)}${Math.random().toString(36).slice(2, 6)}`
}

function nowISO() {
  return new Date().toISOString()
}

/** A timestamp `days` days ago (fractional allowed), for seed data. */
function ago(days: number) {
  return new Date(Date.now() - days * 86_400_000).toISOString()
}

export function seedWorld(myName = 'Jamie Demo', today = todayISO()): World {
  const d = (n: number) => addDays(today, n)
  const members: Member[] = [
    { id: DEMO_ME, fullName: myName, venmo: '@me-demo' },
    { id: 'u-sam', fullName: 'Sam Rivera', email: 'sam.rivera@example.com' },
    { id: 'u-jordan', fullName: 'Jordan Lee', email: 'jordan.lee@example.com', venmo: '@jordanlee' },
    { id: 'u-alex', fullName: 'Alex Patel', email: 'alex.patel@example.com' },
    { id: 'u-casey', fullName: 'Casey Morgan', email: 'casey.morgan@example.com', cashapp: '$caseym' },
    { id: 'u-riley', fullName: 'Riley Kim', email: 'riley.kim@example.com' },
    { id: 'u-avery', fullName: 'Avery Brooks', email: 'avery.brooks@example.com', venmo: '@averyb' },
    { id: 'u-quinn', fullName: 'Quinn Taylor', email: 'quinn.taylor@example.com' },
  ]

  const loan = (l: Partial<LoanRecord> & Pick<LoanRecord, 'id' | 'createdBy' | 'creatorRole' | 'amountCents' | 'counterpartyName'>): LoanRecord => ({
    lenderId: null,
    borrowerId: null,
    startDate: d(-30),
    agreement: 'accepted',
    forgivenCents: 0,
    disputed: false,
    createdAt: ago(30),
    updatedAt: ago(1),
    ...l,
  })

  const loans: LoanRecord[] = [
    loan({ id: 'l-sam', createdBy: DEMO_ME, creatorRole: 'lender', lenderId: DEMO_ME, borrowerId: 'u-sam', counterpartyName: 'Sam Rivera', amountCents: 50000, startDate: d(-45), dueDate: d(6), description: 'Dinner & concert tickets', createdAt: ago(45) }),
    loan({ id: 'l-jordan', createdBy: 'u-jordan', creatorRole: 'lender', lenderId: 'u-jordan', borrowerId: DEMO_ME, counterpartyName: 'You', amountCents: 120000, startDate: d(-60), dueDate: d(-5), description: 'Security deposit help', createdAt: ago(60) }),
    loan({ id: 'l-jordan-2', createdBy: DEMO_ME, creatorRole: 'lender', lenderId: DEMO_ME, borrowerId: 'u-jordan', counterpartyName: 'Jordan Lee', amountCents: 6000, startDate: d(-12), dueDate: d(18), description: 'Concert ticket', createdAt: ago(12) }),
    loan({ id: 'l-alex', createdBy: 'u-alex', creatorRole: 'borrower', lenderId: DEMO_ME, borrowerId: 'u-alex', counterpartyName: 'You', amountCents: 30000, startDate: d(-20), dueDate: d(-10), description: 'Shared hotel room', createdAt: ago(20) }),
    loan({ id: 'l-casey', createdBy: 'u-casey', creatorRole: 'lender', lenderId: 'u-casey', borrowerId: DEMO_ME, counterpartyName: 'You', amountCents: 5000, startDate: d(-3), dueDate: d(11), description: 'Lunch tab', agreement: 'pending', inviteToken: 'demo-casey', createdAt: ago(0.2) }),
    loan({ id: 'l-riley', createdBy: DEMO_ME, creatorRole: 'lender', lenderId: DEMO_ME, borrowerId: 'u-riley', counterpartyName: 'Riley Kim', amountCents: 100000, startDate: d(-90), dueDate: d(2), description: 'Laptop repair', createdAt: ago(90) }),
    loan({ id: 'l-avery', createdBy: 'u-avery', creatorRole: 'lender', lenderId: 'u-avery', borrowerId: DEMO_ME, counterpartyName: 'You', amountCents: 20000, startDate: d(-30), dueDate: d(16), description: 'Weekend getaway', createdAt: ago(30) }),
    loan({ id: 'l-quinn', createdBy: DEMO_ME, creatorRole: 'lender', lenderId: DEMO_ME, borrowerId: 'u-quinn', counterpartyName: 'Quinn Taylor', amountCents: 45000, startDate: d(-10), description: 'Headphones', disputed: true, disputedBy: 'u-quinn', disputeReason: 'They never showed up. I’ll pay once they arrive.', createdAt: ago(10) }),
    loan({ id: 'l-dylan', createdBy: DEMO_ME, creatorRole: 'lender', lenderId: DEMO_ME, borrowerId: null, counterpartyName: 'Dylan Cruz', counterpartyContact: 'dylan.cruz@example.com', amountCents: 10000, startDate: d(-5), dueDate: d(32), description: 'Coffee & a ride to the airport', agreement: 'pending', inviteToken: 'demo-dylan', createdAt: ago(5) }),
  ]

  const pay = (p: Partial<PaymentRecord> & Pick<PaymentRecord, 'id' | 'loanId' | 'amountCents' | 'paidOn' | 'loggedBy' | 'status'>): PaymentRecord => ({
    createdAt: ago(daysAgoFrom(today, p.paidOn)),
    ...p,
  })
  const payments: PaymentRecord[] = [
    pay({ id: 'p-sam-1', loanId: 'l-sam', amountCents: 20000, paidOn: d(-29), method: 'cash', note: 'First chunk', loggedBy: DEMO_ME, status: 'confirmed' }),
    pay({ id: 'p-sam-2', loanId: 'l-sam', amountCents: 10000, paidOn: d(-15), method: 'venmo', loggedBy: 'u-sam', status: 'confirmed', respondedBy: DEMO_ME, respondedAt: ago(14) }),
    pay({ id: 'p-sam-3', loanId: 'l-sam', amountCents: 5000, paidOn: d(-1), method: 'venmo', note: 'Half of what’s left', loggedBy: 'u-sam', status: 'pending' }),
    pay({ id: 'p-jordan-1', loanId: 'l-jordan', amountCents: 30000, paidOn: d(-30), method: 'bank-transfer', loggedBy: DEMO_ME, status: 'confirmed', respondedBy: 'u-jordan', respondedAt: ago(29) }),
    pay({ id: 'p-alex-1', loanId: 'l-alex', amountCents: 30000, paidOn: d(-10), method: 'cash-app', note: 'Settled up', loggedBy: DEMO_ME, status: 'confirmed' }),
    pay({ id: 'p-riley-1', loanId: 'l-riley', amountCents: 20000, paidOn: d(-60), method: 'bank-transfer', loggedBy: DEMO_ME, status: 'confirmed' }),
    pay({ id: 'p-riley-2', loanId: 'l-riley', amountCents: 20000, paidOn: d(-30), method: 'venmo', loggedBy: 'u-riley', status: 'confirmed', respondedBy: DEMO_ME, respondedAt: ago(29) }),
    pay({ id: 'p-avery-1', loanId: 'l-avery', amountCents: 8000, paidOn: d(-10), method: 'cash-app', loggedBy: DEMO_ME, status: 'confirmed', respondedBy: 'u-avery', respondedAt: ago(9) }),
    pay({ id: 'p-avery-2', loanId: 'l-avery', amountCents: 4000, paidOn: d(-2), method: 'venmo', loggedBy: DEMO_ME, status: 'pending' }),
  ]

  const proposals: ProposalRecord[] = [
    { id: 'pr-riley', loanId: 'l-riley', kind: 'due_date', newDueDate: d(16), message: 'Can I have two more weeks? Paycheck timing.', proposedBy: 'u-riley', status: 'open', createdAt: ago(0.5) },
  ]

  const nudges: NudgeRecord[] = [
    { id: 'n-jordan', loanId: 'l-jordan', sentBy: 'u-jordan', tone: 'friendly', message: nudgeMessage('friendly', { borrowerName: myName, lenderName: 'Jordan Lee', outstandingCents: 90000, dueDate: d(-5), description: 'Security deposit help', today }), createdAt: ago(2) },
  ]

  const act = (a: Omit<ActivityRecord, 'id'>): ActivityRecord => ({ id: uid('a'), ...a })
  const activity: ActivityRecord[] = [
    act({ loanId: 'l-sam', actorId: DEMO_ME, kind: 'loan_created', detail: 'added a $500.00 loan', amountCents: 50000, createdAt: ago(45) }),
    act({ loanId: 'l-sam', actorId: 'u-sam', kind: 'loan_accepted', detail: 'accepted the loan', createdAt: ago(44.8) }),
    act({ loanId: 'l-sam', actorId: DEMO_ME, kind: 'payment_logged', detail: 'recorded receiving $200.00', amountCents: 20000, createdAt: ago(29) }),
    act({ loanId: 'l-sam', actorId: 'u-sam', kind: 'payment_logged', detail: 'reported paying $100.00 by Venmo', amountCents: 10000, createdAt: ago(15) }),
    act({ loanId: 'l-sam', actorId: DEMO_ME, kind: 'payment_confirmed', detail: 'confirmed the $100.00 payment', amountCents: 10000, createdAt: ago(14) }),
    act({ loanId: 'l-sam', actorId: 'u-sam', kind: 'payment_logged', detail: 'reported paying $50.00 by Venmo', amountCents: 5000, createdAt: ago(1) }),
    act({ loanId: 'l-jordan', actorId: 'u-jordan', kind: 'loan_created', detail: 'added a $1,200.00 loan', amountCents: 120000, createdAt: ago(60) }),
    act({ loanId: 'l-jordan', actorId: DEMO_ME, kind: 'loan_accepted', detail: 'accepted the loan', createdAt: ago(59.9) }),
    act({ loanId: 'l-jordan', actorId: DEMO_ME, kind: 'payment_logged', detail: 'reported paying $300.00 by bank transfer', amountCents: 30000, createdAt: ago(30) }),
    act({ loanId: 'l-jordan', actorId: 'u-jordan', kind: 'payment_confirmed', detail: 'confirmed the $300.00 payment', amountCents: 30000, createdAt: ago(29) }),
    act({ loanId: 'l-jordan', actorId: 'u-jordan', kind: 'nudge_sent', detail: 'sent a friendly reminder', createdAt: ago(2) }),
    act({ loanId: 'l-jordan-2', actorId: DEMO_ME, kind: 'loan_created', detail: 'added a $60.00 loan', amountCents: 6000, createdAt: ago(12) }),
    act({ loanId: 'l-jordan-2', actorId: 'u-jordan', kind: 'loan_accepted', detail: 'accepted the loan', createdAt: ago(11.9) }),
    act({ loanId: 'l-alex', actorId: 'u-alex', kind: 'loan_created', detail: 'added a $300.00 loan', amountCents: 30000, createdAt: ago(20) }),
    act({ loanId: 'l-alex', actorId: DEMO_ME, kind: 'loan_accepted', detail: 'accepted the loan', createdAt: ago(19.9) }),
    act({ loanId: 'l-alex', actorId: DEMO_ME, kind: 'payment_logged', detail: 'recorded receiving $300.00', amountCents: 30000, createdAt: ago(10) }),
    act({ loanId: 'l-casey', actorId: 'u-casey', kind: 'loan_created', detail: 'added a $50.00 loan', amountCents: 5000, createdAt: ago(0.2) }),
    act({ loanId: 'l-riley', actorId: DEMO_ME, kind: 'loan_created', detail: 'added a $1,000.00 loan', amountCents: 100000, createdAt: ago(90) }),
    act({ loanId: 'l-riley', actorId: 'u-riley', kind: 'loan_accepted', detail: 'accepted the loan', createdAt: ago(89.9) }),
    act({ loanId: 'l-riley', actorId: 'u-riley', kind: 'proposal_made', detail: `asked to move the due date to ${shortDate(d(16))}`, createdAt: ago(0.5) }),
    act({ loanId: 'l-avery', actorId: 'u-avery', kind: 'loan_created', detail: 'added a $200.00 loan', amountCents: 20000, createdAt: ago(30) }),
    act({ loanId: 'l-avery', actorId: DEMO_ME, kind: 'loan_accepted', detail: 'accepted the loan', createdAt: ago(29.9) }),
    act({ loanId: 'l-avery', actorId: DEMO_ME, kind: 'payment_logged', detail: 'reported paying $40.00 by Venmo', amountCents: 4000, createdAt: ago(2) }),
    act({ loanId: 'l-quinn', actorId: DEMO_ME, kind: 'loan_created', detail: 'added a $450.00 loan', amountCents: 45000, createdAt: ago(10) }),
    act({ loanId: 'l-quinn', actorId: 'u-quinn', kind: 'loan_accepted', detail: 'accepted the loan', createdAt: ago(9.9) }),
    act({ loanId: 'l-quinn', actorId: 'u-quinn', kind: 'dispute_opened', detail: 'flagged a problem', createdAt: ago(3) }),
    act({ loanId: 'l-dylan', actorId: DEMO_ME, kind: 'loan_created', detail: 'added a $100.00 loan and sent an invite', amountCents: 10000, createdAt: ago(5) }),
  ]

  return { members, loans, payments, proposals, nudges, activity }
}

function daysAgoFrom(today: string, iso: string): number {
  const a = Date.parse(`${iso}T12:00:00Z`)
  const b = Date.parse(`${today}T12:00:00Z`)
  return Math.max(0, (b - a) / 86_400_000)
}

export class DemoRepo implements Repo {
  readonly mode = 'demo' as const
  private w: World

  constructor(myName = 'Jamie Demo') {
    this.w = seedWorld(myName)
  }

  /** Reset the demo world (used by Settings → Reset demo). */
  reset(myName = 'Jamie Demo') {
    this.w = seedWorld(myName)
  }

  setMyName(name: string) {
    const me = this.w.members.find((m) => m.id === DEMO_ME)
    if (me && name.trim()) me.fullName = name.trim()
  }

  /** People "View as" can switch to. */
  demoPeople(): Member[] {
    return this.w.members.map((m) => ({ ...m }))
  }

  // ---------------------------------------------------------------- helpers

  private today() {
    return todayISO()
  }

  private member(id: string) {
    const m = this.w.members.find((x) => x.id === id)
    if (!m) throw new LedgerError('Unknown person.')
    return m
  }

  private loanOrThrow(id: string) {
    const l = this.w.loans.find((x) => x.id === id)
    if (!l) throw new LedgerError('That loan doesn’t exist.')
    return l
  }

  private view(actorId: string, loan: LoanRecord): LoanView {
    const v = buildLoanView(this.snapshotFor(actorId), loan, actorId, this.today())
    if (!v) throw new LedgerError('You’re not on this loan.')
    return v
  }

  private log(loanId: string, actorId: string, kind: ActivityKind, detail: string, amountCents?: number) {
    this.w.activity.push({ id: uid('a'), loanId, actorId, kind, detail, amountCents, createdAt: nowISO() })
  }

  private touch(loan: LoanRecord) {
    loan.updatedAt = nowISO()
  }

  private snapshotFor(actorId: string): Snapshot {
    const loans = this.w.loans.filter((l) => roleOf(l, actorId) !== null)
    const ids = new Set(loans.map((l) => l.id))
    const memberIds = new Set<string>([actorId])
    loans.forEach((l) => {
      if (l.lenderId) memberIds.add(l.lenderId)
      if (l.borrowerId) memberIds.add(l.borrowerId)
      memberIds.add(l.createdBy)
    })
    const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x))
    return clone({
      me: this.member(actorId),
      members: this.w.members.filter((m) => memberIds.has(m.id)),
      loans,
      payments: this.w.payments.filter((p) => ids.has(p.loanId)),
      proposals: this.w.proposals.filter((p) => ids.has(p.loanId)),
      nudges: this.w.nudges.filter((n) => ids.has(n.loanId)),
      activity: this.w.activity.filter((a) => ids.has(a.loanId)),
    })
  }

  // -------------------------------------------------------------------- API

  async load(actorId: string): Promise<Snapshot> {
    return this.snapshotFor(actorId)
  }

  async createLoan(actorId: string, input: NewLoanInput) {
    assertNewLoan(input)
    const now = nowISO()
    const linked = input.counterpartyId && input.counterpartyId !== actorId ? this.member(input.counterpartyId) : null
    const token = linked ? null : newToken()
    const loan: LoanRecord = {
      id: uid('l'),
      createdBy: actorId,
      creatorRole: input.myRole,
      lenderId: input.myRole === 'lender' ? actorId : linked?.id ?? null,
      borrowerId: input.myRole === 'borrower' ? actorId : linked?.id ?? null,
      counterpartyName: linked?.fullName ?? input.counterpartyName.trim(),
      counterpartyContact: input.counterpartyContact?.trim() || undefined,
      amountCents: input.amountCents,
      startDate: input.startDate,
      dueDate: input.dueDate || undefined,
      description: input.description?.trim() || undefined,
      agreement: 'pending',
      forgivenCents: 0,
      disputed: false,
      inviteToken: token ?? undefined,
      createdAt: now,
      updatedAt: now,
    }
    this.w.loans.push(loan)
    this.log(loan.id, actorId, 'loan_created', `added a ${formatCents(loan.amountCents)} loan${token ? ' and sent an invite' : ''}`, loan.amountCents)
    return { loanId: loan.id, inviteToken: token }
  }

  async getInvite(actorId: string, token: string): Promise<InvitePreview | null> {
    const loan = this.w.loans.find((l) => l.inviteToken === token)
    if (!loan) return null
    const b = balances(loan, this.w.payments)
    return {
      token,
      loanId: loan.id,
      fromName: firstName(this.member(loan.createdBy).fullName),
      yourRole: otherRole(loan.creatorRole),
      amountCents: loan.amountCents,
      startDate: loan.startDate,
      dueDate: loan.dueDate,
      description: loan.description,
      agreement: loan.agreement,
      confirmedPaidCents: b.confirmedCents,
    }
  }

  private claim(actorId: string, token: string) {
    const loan = this.w.loans.find((l) => l.inviteToken === token)
    if (!loan) throw new LedgerError('This invite link isn’t valid anymore.')
    if (loan.agreement !== 'pending') throw new LedgerError('This invite has already been answered.')
    if (loan.createdBy === actorId) throw new LedgerError('This is your own invite. Share it with the other person.')
    const seat = otherRole(loan.creatorRole)
    const current = seatOf(loan, seat)
    if (current && current !== actorId) throw new LedgerError('Someone else already joined this loan.')
    return { loan, seat }
  }

  async acceptInvite(actorId: string, token: string) {
    const { loan, seat } = this.claim(actorId, token)
    if (seat === 'lender') loan.lenderId = actorId
    else loan.borrowerId = actorId
    loan.agreement = 'accepted'
    loan.inviteToken = undefined
    this.touch(loan)
    this.log(loan.id, actorId, 'loan_accepted', 'accepted the loan')
    return { loanId: loan.id }
  }

  async declineInvite(actorId: string, token: string, reason?: string) {
    const { loan } = this.claim(actorId, token)
    loan.agreement = 'declined'
    loan.declineReason = reason?.trim() || undefined
    loan.inviteToken = undefined
    this.touch(loan)
    this.log(loan.id, actorId, 'loan_declined', reason?.trim() ? `declined: “${reason.trim()}”` : 'declined the loan')
  }

  async respondToLoan(actorId: string, loanId: string, accept: boolean, reason?: string) {
    const loan = this.loanOrThrow(loanId)
    const v = this.view(actorId, loan)
    if (!v.can.respondToInvite) throw new LedgerError('There’s nothing to answer on this loan.')
    if (accept) {
      if (v.role === 'lender') loan.lenderId = actorId
      else loan.borrowerId = actorId
      loan.agreement = 'accepted'
      loan.inviteToken = undefined
      this.log(loan.id, actorId, 'loan_accepted', 'accepted the loan')
    } else {
      loan.agreement = 'declined'
      loan.declineReason = reason?.trim() || undefined
      loan.inviteToken = undefined
      this.log(loan.id, actorId, 'loan_declined', reason?.trim() ? `declined: “${reason.trim()}”` : 'declined the loan')
    }
    this.touch(loan)
  }

  async cancelLoan(actorId: string, loanId: string) {
    const loan = this.loanOrThrow(loanId)
    const v = this.view(actorId, loan)
    if (!v.can.cancel) throw new LedgerError('Only the person who added a loan can withdraw it, and only before it’s accepted.')
    loan.agreement = 'cancelled'
    loan.inviteToken = undefined
    this.touch(loan)
    this.log(loan.id, actorId, 'loan_cancelled', 'withdrew the loan')
  }

  async resendLoan(actorId: string, loanId: string) {
    const loan = this.loanOrThrow(loanId)
    if (loan.createdBy !== actorId || loan.agreement !== 'declined') {
      throw new LedgerError('Only a declined loan you added can be sent again.')
    }
    const otherSeat = otherRole(loan.creatorRole)
    const linked = seatOf(loan, otherSeat)
    loan.agreement = 'pending'
    loan.declineReason = undefined
    loan.inviteToken = linked ? undefined : newToken()
    this.touch(loan)
    this.log(loan.id, actorId, 'loan_created', 'sent the loan again')
    return { inviteToken: loan.inviteToken ?? null }
  }

  async logPayment(actorId: string, loanId: string, input: NewPaymentInput) {
    const loan = this.loanOrThrow(loanId)
    const v = this.view(actorId, loan)
    assertCanLogPayment(v, input.amountCents, input.paidOn)
    const status = initialPaymentStatus(v.role)
    this.w.payments.push({
      id: uid('p'),
      loanId,
      amountCents: input.amountCents,
      paidOn: input.paidOn,
      method: input.method,
      note: input.note?.trim() || undefined,
      loggedBy: actorId,
      status,
      createdAt: nowISO(),
    })
    this.touch(loan)
    const how = input.method ? ` by ${methodLabel(input.method)}` : ''
    this.log(
      loanId,
      actorId,
      'payment_logged',
      status === 'confirmed'
        ? `recorded receiving ${formatCents(input.amountCents)}`
        : `reported paying ${formatCents(input.amountCents)}${how}`,
      input.amountCents,
    )
  }

  async respondPayment(actorId: string, paymentId: string, confirm: boolean, reason?: string) {
    const p = this.w.payments.find((x) => x.id === paymentId)
    if (!p) throw new LedgerError('That payment doesn’t exist.')
    const loan = this.loanOrThrow(p.loanId)
    const v = this.view(actorId, loan)
    assertCanRespondToPayment(v, p, actorId)
    p.status = confirm ? 'confirmed' : 'rejected'
    p.respondedBy = actorId
    p.respondedAt = nowISO()
    if (!confirm) p.rejectReason = reason?.trim() || undefined
    this.touch(loan)
    this.log(
      loan.id,
      actorId,
      confirm ? 'payment_confirmed' : 'payment_rejected',
      confirm
        ? `confirmed the ${formatCents(p.amountCents)} payment`
        : `didn’t receive the ${formatCents(p.amountCents)} payment${reason?.trim() ? `: “${reason.trim()}”` : ''}`,
      p.amountCents,
    )
  }

  async proposeChange(actorId: string, loanId: string, input: NewProposalInput) {
    const loan = this.loanOrThrow(loanId)
    const v = this.view(actorId, loan)
    assertCanPropose(v, input.kind, input.newDueDate, input.newAmountCents)
    this.w.proposals.push({
      id: uid('pr'),
      loanId,
      kind: input.kind,
      newDueDate: input.kind === 'due_date' ? input.newDueDate : undefined,
      newAmountCents: input.kind === 'amount' ? input.newAmountCents : undefined,
      message: input.message?.trim() || undefined,
      proposedBy: actorId,
      status: 'open',
      createdAt: nowISO(),
    })
    this.touch(loan)
    this.log(
      loanId,
      actorId,
      'proposal_made',
      input.kind === 'due_date'
        ? `asked to move the due date to ${shortDate(input.newDueDate!)}`
        : `asked to change the amount to ${formatCents(input.newAmountCents!)}`,
    )
  }

  async respondProposal(actorId: string, proposalId: string, accept: boolean) {
    const p = this.w.proposals.find((x) => x.id === proposalId)
    if (!p) throw new LedgerError('That request doesn’t exist.')
    const loan = this.loanOrThrow(p.loanId)
    this.view(actorId, loan)
    assertCanRespondToProposal(p, actorId)
    if (accept && p.kind === 'amount') {
      // Re-check the floor at answer time: payments may have been logged since.
      const b = balances(loan, this.w.payments)
      if ((p.newAmountCents ?? 0) < b.confirmedCents + b.pendingCents + loan.forgivenCents) {
        throw new LedgerError('Payments logged since this request make the new amount too low. Decline it and ask again.')
      }
    }
    p.status = accept ? 'accepted' : 'declined'
    p.respondedAt = nowISO()
    if (accept) Object.assign(loan, applyProposal(loan, p))
    this.touch(loan)
    this.log(loan.id, actorId, accept ? 'proposal_accepted' : 'proposal_declined', accept ? 'accepted the change' : 'declined the change')
  }

  async withdrawProposal(actorId: string, proposalId: string) {
    const p = this.w.proposals.find((x) => x.id === proposalId)
    if (!p) throw new LedgerError('That request doesn’t exist.')
    if (p.proposedBy !== actorId || p.status !== 'open') throw new LedgerError('You can only withdraw your own open request.')
    p.status = 'withdrawn'
    p.respondedAt = nowISO()
    const loan = this.loanOrThrow(p.loanId)
    this.touch(loan)
    this.log(loan.id, actorId, 'proposal_withdrawn', 'withdrew a request')
  }

  async forgiveRest(actorId: string, loanId: string) {
    const loan = this.loanOrThrow(loanId)
    const v = this.view(actorId, loan)
    if (!v.can.forgive) throw new LedgerError('Only the lender can forgive what’s left.')
    if (v.pendingCents > 0) throw new LedgerError('Confirm or reject the waiting payment first.')
    const amount = v.outstandingCents
    loan.forgivenCents += amount
    // An open request no longer makes sense once the loan is closed.
    this.w.proposals
      .filter((p) => p.loanId === loanId && p.status === 'open')
      .forEach((p) => {
        p.status = 'withdrawn'
        p.respondedAt = nowISO()
      })
    this.touch(loan)
    this.log(loanId, actorId, 'forgiven', `forgave the remaining ${formatCents(amount)}`, amount)
  }

  async setDispute(actorId: string, loanId: string, disputed: boolean, reason?: string) {
    const loan = this.loanOrThrow(loanId)
    const v = this.view(actorId, loan)
    if (disputed) {
      if (!v.can.dispute) throw new LedgerError('This loan can’t be flagged right now.')
      if (!reason?.trim()) throw new LedgerError('Say what doesn’t look right so the other person can fix it.')
      loan.disputed = true
      loan.disputedBy = actorId
      loan.disputeReason = reason.trim()
      this.log(loanId, actorId, 'dispute_opened', `flagged a problem: “${reason.trim()}”`)
    } else {
      if (!v.can.resolveDispute) throw new LedgerError('There’s no problem flagged on this loan.')
      loan.disputed = false
      loan.disputedBy = undefined
      loan.disputeReason = undefined
      this.log(loanId, actorId, 'dispute_resolved', 'marked the problem as sorted')
    }
    this.touch(loan)
  }

  async sendNudge(actorId: string, loanId: string, tone: ReminderTone) {
    const loan = this.loanOrThrow(loanId)
    const v = this.view(actorId, loan)
    if (!v.can.nudge) {
      if (v.can.nudgeAvailableOn) throw new LedgerError(`You can send the next reminder on ${shortDate(v.can.nudgeAvailableOn)}.`)
      throw new LedgerError('Only the lender can send reminders on an open loan.')
    }
    const message = nudgeMessage(tone, {
      borrowerName: v.counterparty.name,
      lenderName: this.member(actorId).fullName,
      outstandingCents: v.outstandingCents,
      dueDate: loan.dueDate,
      description: loan.description,
      today: this.today(),
    })
    this.w.nudges.push({ id: uid('n'), loanId, sentBy: actorId, tone, message, createdAt: nowISO() })
    this.log(loanId, actorId, 'nudge_sent', `sent a ${tone} reminder`)
    return { message }
  }

  async updateProfile(actorId: string, fields: Partial<Omit<Member, 'id'>>) {
    const m = this.member(actorId)
    Object.assign(m, Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, typeof v === 'string' ? v.trim() || undefined : v])))
    if (!m.fullName) m.fullName = 'You'
  }
}
