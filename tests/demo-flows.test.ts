// End-to-end flows through the demo backend, acting as BOTH people.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DemoRepo, DEMO_ME } from '../lib/repo/demo'
import { buildLoanView, needsFor, todayISO, addDays } from '../lib/ledger'

const today = todayISO()

async function viewFor(repo: DemoRepo, who: string, loanId: string) {
  const s = await repo.load(who)
  const l = s.loans.find((x) => x.id === loanId)
  return l ? buildLoanView(s, l, who, today) : null
}

test('invite by link: create → the other person accepts → both see Active', async () => {
  const repo = new DemoRepo('Brad')
  const { loanId, inviteToken } = await repo.createLoan(DEMO_ME, {
    myRole: 'lender', counterpartyName: 'New Friend', amountCents: 2500, startDate: today,
  })
  assert.ok(inviteToken)
  // Sam can't see it before joining.
  assert.equal(await viewFor(repo, 'u-sam', loanId), null)
  const preview = await repo.getInvite('u-sam', inviteToken!)
  assert.equal(preview?.yourRole, 'borrower')
  assert.equal(preview?.fromName, 'Brad')
  await repo.acceptInvite('u-sam', inviteToken!)
  const mine = await viewFor(repo, DEMO_ME, loanId)
  const theirs = await viewFor(repo, 'u-sam', loanId)
  assert.equal(mine?.status, 'active')
  assert.equal(theirs?.role, 'borrower')
  assert.equal(mine?.counterparty.name, 'Sam Rivera')
  // Token is single-use.
  await assert.rejects(repo.acceptInvite('u-jordan', inviteToken!))
})

test('creator cannot accept their own invite', async () => {
  const repo = new DemoRepo()
  const { inviteToken } = await repo.createLoan(DEMO_ME, { myRole: 'borrower', counterpartyName: 'X', amountCents: 100, startDate: today })
  await assert.rejects(repo.acceptInvite(DEMO_ME, inviteToken!), /your own invite/)
})

test('linked invite: decline with reason, edit-free resend, then accept', async () => {
  const repo = new DemoRepo()
  const { loanId, inviteToken } = await repo.createLoan(DEMO_ME, {
    myRole: 'borrower', counterpartyName: 'Avery Brooks', counterpartyId: 'u-avery', amountCents: 1500, startDate: today,
  })
  assert.equal(inviteToken, null)
  const avery = await viewFor(repo, 'u-avery', loanId)
  assert.equal(avery?.role, 'lender')
  assert.ok(needsFor([avery!], 'u-avery').some((n) => n.kind === 'invite'))
  await repo.respondToLoan('u-avery', loanId, false, 'It was $20')
  assert.equal((await viewFor(repo, DEMO_ME, loanId))?.status, 'declined')
  await repo.resendLoan(DEMO_ME, loanId)
  await repo.respondToLoan('u-avery', loanId, true)
  assert.equal((await viewFor(repo, DEMO_ME, loanId))?.status, 'active')
})

test('borrower payment waits; lender confirms; balance moves only then', async () => {
  const repo = new DemoRepo()
  // Seed: Sam owes me on l-sam with a $50 pending payment already.
  await repo.respondPayment(DEMO_ME, 'p-sam-3', true)
  let v = await viewFor(repo, DEMO_ME, 'l-sam')
  assert.equal(v?.outstandingCents, 50000 - 35000)
  await repo.logPayment('u-sam', 'l-sam', { amountCents: 5000, paidOn: today, method: 'cash' })
  v = await viewFor(repo, DEMO_ME, 'l-sam')
  assert.equal(v?.pendingCents, 5000)
  assert.equal(v?.outstandingCents, 15000)
  const pending = v!.payments.find((p) => p.status === 'pending')!
  // The borrower can't confirm their own payment.
  await assert.rejects(repo.respondPayment('u-sam', pending.id, true), /received the money/)
  await repo.respondPayment(DEMO_ME, pending.id, false, 'Not in my Venmo')
  v = await viewFor(repo, DEMO_ME, 'l-sam')
  assert.equal(v?.pendingCents, 0)
  assert.equal(v?.outstandingCents, 15000)
})

test('lender-logged payment counts right away and can close the loan', async () => {
  const repo = new DemoRepo()
  await repo.logPayment(DEMO_ME, 'l-jordan-2', { amountCents: 6000, paidOn: today })
  const mine = await viewFor(repo, DEMO_ME, 'l-jordan-2')
  const theirs = await viewFor(repo, 'u-jordan', 'l-jordan-2')
  assert.equal(mine?.status, 'paid-in-full')
  assert.equal(theirs?.status, 'paid-in-full')
})

test('due-date request: only the other side can answer it', async () => {
  const repo = new DemoRepo()
  await assert.rejects(repo.respondProposal('u-riley', 'pr-riley', true), /your own request/)
  await repo.respondProposal(DEMO_ME, 'pr-riley', true)
  const v = await viewFor(repo, 'u-riley', 'l-riley')
  assert.equal(v?.loan.dueDate, addDays(today, 16))
  assert.equal(v?.openProposal, undefined)
})

test('forgive closes the loan for both; borrower cannot forgive', async () => {
  const repo = new DemoRepo()
  await assert.rejects(repo.forgiveRest('u-jordan', 'l-jordan-2'), /Only the lender/)
  await repo.forgiveRest(DEMO_ME, 'l-jordan-2')
  assert.equal((await viewFor(repo, 'u-jordan', 'l-jordan-2'))?.status, 'forgiven')
})

test('forgive is blocked while a payment waits for confirmation', async () => {
  const repo = new DemoRepo()
  await assert.rejects(repo.forgiveRest(DEMO_ME, 'l-sam'), /waiting payment/)
})

test('dispute needs a reason and either side can resolve it', async () => {
  const repo = new DemoRepo()
  await assert.rejects(repo.setDispute('u-sam', 'l-sam', true, '  '), /Say what/)
  await repo.setDispute('u-sam', 'l-sam', true, 'I paid $50 more than this shows')
  const me = await viewFor(repo, DEMO_ME, 'l-sam')
  assert.ok(needsFor([me!], DEMO_ME).some((n) => n.kind === 'dispute'))
  await repo.setDispute(DEMO_ME, 'l-sam', false)
  assert.equal((await viewFor(repo, 'u-sam', 'l-sam'))?.loan.disputed, false)
})

test('nudges: lender only, then a 3-day wait', async () => {
  const repo = new DemoRepo()
  await assert.rejects(repo.sendNudge(DEMO_ME, 'l-jordan', 'friendly'), /lender/) // I'm the borrower there
  const { message } = await repo.sendNudge(DEMO_ME, 'l-sam', 'playful')
  assert.match(message, /Sam/)
  await assert.rejects(repo.sendNudge(DEMO_ME, 'l-sam', 'friendly'), /next reminder/)
})

test('privacy: people only load loans they are on', async () => {
  const repo = new DemoRepo()
  const sam = await repo.load('u-sam')
  assert.deepEqual(sam.loans.map((l) => l.id), ['l-sam'])
  assert.ok(sam.members.every((m) => ['u-sam', DEMO_ME].includes(m.id)))
})
