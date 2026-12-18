import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  addDays,
  balances,
  buildLoanView,
  formatCents,
  isValidISODate,
  needsFor,
  nudgeMessage,
  peopleFrom,
  statusOf,
  toCents,
  totalsFor,
  LedgerError,
  assertCanLogPayment,
  assertCanPropose,
} from '../lib/ledger'
import type { LoanRecord, PaymentRecord, Snapshot } from '../types/app'

const TODAY = '2026-12-18'

function loan(over: Partial<LoanRecord> = {}): LoanRecord {
  return {
    id: 'l1',
    createdBy: 'a',
    creatorRole: 'lender',
    lenderId: 'a',
    borrowerId: 'b',
    counterpartyName: 'Bee',
    amountCents: 10000,
    startDate: '2026-12-01',
    dueDate: '2026-12-31',
    agreement: 'accepted',
    forgivenCents: 0,
    disputed: false,
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
    ...over,
  }
}

function pay(over: Partial<PaymentRecord>): PaymentRecord {
  return {
    id: Math.random().toString(36),
    loanId: 'l1',
    amountCents: 1000,
    paidOn: '2026-12-10',
    loggedBy: 'b',
    status: 'confirmed',
    createdAt: '2026-12-10T00:00:00Z',
    ...over,
  }
}

function snap(l: LoanRecord, payments: PaymentRecord[] = [], extra: Partial<Snapshot> = {}): Snapshot {
  return {
    me: { id: 'a', fullName: 'Ay Lender' },
    members: [
      { id: 'a', fullName: 'Ay Lender' },
      { id: 'b', fullName: 'Bee Borrower' },
    ],
    loans: [l],
    payments,
    proposals: [],
    nudges: [],
    activity: [],
    ...extra,
  }
}

test('money helpers round to whole cents', () => {
  assert.equal(toCents('12.345'), 1235)
  assert.equal(toCents('$1,200.50'), 120050)
  assert.ok(Number.isNaN(toCents('abc')))
  assert.equal(formatCents(123456), '$1,234.56')
  assert.equal(formatCents(-500, { sign: true }), '-$5.00')
  assert.equal(formatCents(500, { sign: true }), '+$5.00')
})

test('dates', () => {
  assert.equal(addDays('2026-12-30', 3), '2027-01-02')
  assert.ok(isValidISODate('2026-02-28'))
  assert.ok(!isValidISODate('2026-02-30'))
  assert.ok(!isValidISODate('12/01/2026'))
})

test('only confirmed payments reduce the balance; pending shows separately', () => {
  const l = loan()
  const b = balances(l, [
    pay({ amountCents: 3000, status: 'confirmed' }),
    pay({ amountCents: 2000, status: 'pending' }),
    pay({ amountCents: 9999, status: 'rejected' }),
  ])
  assert.equal(b.confirmedCents, 3000)
  assert.equal(b.pendingCents, 2000)
  assert.equal(b.outstandingCents, 7000)
  assert.equal(b.roomCents, 5000)
  assert.equal(b.progressPct, 30)
})

test('status: pending, overdue, paid, forgiven, declined', () => {
  const zero = balances(loan(), [])
  assert.equal(statusOf(loan({ agreement: 'pending' }), zero, TODAY), 'pending')
  assert.equal(statusOf(loan({ agreement: 'declined' }), zero, TODAY), 'declined')
  assert.equal(statusOf(loan({ dueDate: '2026-12-01' }), zero, TODAY), 'overdue')
  assert.equal(statusOf(loan(), zero, TODAY), 'active')
  const paid = balances(loan(), [pay({ amountCents: 10000 })])
  assert.equal(statusOf(loan(), paid, TODAY), 'paid-in-full')
  const forgivenLoan = loan({ forgivenCents: 4000 })
  const f = balances(forgivenLoan, [pay({ amountCents: 6000 })])
  assert.equal(statusOf(forgivenLoan, f, TODAY), 'forgiven')
})

test('each side sees the loan from its own seat', () => {
  const l = loan()
  const s = snap(l)
  const lender = buildLoanView(s, l, 'a', TODAY)!
  const borrower = buildLoanView(s, l, 'b', TODAY)!
  assert.equal(lender.role, 'lender')
  assert.equal(lender.counterparty.name, 'Bee Borrower')
  assert.equal(borrower.role, 'borrower')
  assert.equal(borrower.counterparty.name, 'Ay Lender')
  assert.equal(buildLoanView(s, l, 'stranger', TODAY), null)
  // Only lenders nudge and forgive.
  assert.ok(lender.can.nudge && lender.can.forgive)
  assert.ok(!borrower.can.nudge && !borrower.can.forgive)
})

test('pending invite: creator waits, the other side is asked', () => {
  const l = loan({ agreement: 'pending', borrowerId: 'b' })
  const s = snap(l)
  const creator = buildLoanView(s, l, 'a', TODAY)!
  const invitee = buildLoanView(s, l, 'b', TODAY)!
  assert.equal(creator.waitingOn, 'them')
  assert.ok(creator.can.cancel && !creator.can.respondToInvite)
  assert.equal(invitee.waitingOn, 'you')
  assert.ok(invitee.can.respondToInvite && !invitee.can.cancel && !invitee.can.logPayment)
  assert.equal(needsFor([invitee], 'b')[0].kind, 'invite')
  assert.equal(needsFor([creator], 'a').length, 0)
})

test('a borrower-logged payment asks the lender, not the borrower', () => {
  const l = loan()
  const p = pay({ status: 'pending', loggedBy: 'b', amountCents: 2500 })
  const s = snap(l, [p])
  const lender = buildLoanView(s, l, 'a', TODAY)!
  const borrower = buildLoanView(s, l, 'b', TODAY)!
  const lenderNeeds = needsFor([lender], 'a')
  assert.equal(lenderNeeds.length, 1)
  assert.equal(lenderNeeds[0].kind, 'confirm_payment')
  assert.equal(needsFor([borrower], 'b').length, 0)
  assert.equal(borrower.waitingOn, 'them')
})

test('payments cannot exceed what is left, counting pending ones', () => {
  const l = loan()
  const s = snap(l, [pay({ amountCents: 6000, status: 'confirmed' }), pay({ amountCents: 3000, status: 'pending' })])
  const borrower = buildLoanView(s, l, 'b', TODAY)!
  assert.equal(borrower.roomCents, 1000)
  assert.throws(() => assertCanLogPayment(borrower, 1001, TODAY), LedgerError)
  assert.doesNotThrow(() => assertCanLogPayment(borrower, 1000, TODAY))
})

test('amount change cannot go below what is already paid or logged', () => {
  const l = loan()
  const s = snap(l, [pay({ amountCents: 4000 }), pay({ amountCents: 1000, status: 'pending' })])
  const v = buildLoanView(s, l, 'b', TODAY)!
  assert.throws(() => assertCanPropose(v, 'amount', undefined, 4999), /can’t go below/)
  assert.doesNotThrow(() => assertCanPropose(v, 'amount', undefined, 5000))
  assert.throws(() => assertCanPropose(v, 'due_date', '2026-11-01'), /before the start/)
})

test('nudge cooldown is 3 days', () => {
  const l = loan()
  const s = snap(l, [], {
    nudges: [{ id: 'n', loanId: 'l1', sentBy: 'a', tone: 'friendly', message: 'x', createdAt: '2026-12-17T10:00:00Z' }],
  })
  const v = buildLoanView(s, l, 'a', TODAY)!
  assert.equal(v.can.nudge, false)
  assert.equal(v.can.nudgeAvailableOn, '2026-12-20')
  const later = buildLoanView(s, l, 'a', '2026-12-20')!
  assert.equal(later.can.nudge, true)
})

test('totals and people net out both directions', () => {
  const lent = loan({ id: 'l1', amountCents: 10000 })
  const borrowed = loan({ id: 'l2', amountCents: 4000, createdBy: 'b', creatorRole: 'lender', lenderId: 'b', borrowerId: 'a' })
  const s: Snapshot = { ...snap(lent), loans: [lent, borrowed] }
  const views = s.loans.map((l) => buildLoanView(s, l, 'a', TODAY)!)
  const t = totalsFor(views)
  assert.equal(t.owedToYouCents, 10000)
  assert.equal(t.youOweCents, 4000)
  assert.equal(t.netCents, 6000)
  const people = peopleFrom(views)
  assert.equal(people.length, 1)
  assert.equal(people[0].netCents, 6000)
  assert.equal(people[0].loanCount, 2)
})

test('nudge text stays friendly and never threatens', () => {
  for (const tone of ['friendly', 'direct', 'playful'] as const) {
    const m = nudgeMessage(tone, { borrowerName: 'Sam Rivera', lenderName: 'Brad K', outstandingCents: 5000, dueDate: '2026-12-01', today: TODAY })
    assert.match(m, /Sam/)
    assert.match(m, /\$50\.00/)
    assert.doesNotMatch(m, /legal|credit|collect|late fee|court/i)
  }
})
