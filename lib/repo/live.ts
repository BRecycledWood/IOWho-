// Live backend: Supabase tables (read through row-level security) and the
// server functions in supabase/migrations (all writes).

import { supabase } from '@/lib/supabase'
import { LedgerError, buildLoanView, nudgeMessage, todayISO } from '@/lib/ledger'
import type {
  ActivityKind,
  InvitePreview,
  LoanRecord,
  Member,
  NewLoanInput,
  NewPaymentInput,
  NewProposalInput,
  PaymentMethod,
  ReminderTone,
  Snapshot,
} from '@/types/app'
import type { Repo } from './types'

type Row = Record<string, any>

const u = <T,>(v: T | null | undefined): T | undefined => (v === null ? undefined : v)

function fail(error: { message?: string } | null): never {
  throw new LedgerError(error?.message?.replace(/^.*?ERROR:\s*/, '') || 'Something went wrong. Try again.')
}

function toMember(r: Row): Member {
  return {
    id: r.id,
    fullName: r.full_name || 'Member',
    email: u(r.email),
    phone: u(r.phone),
    venmo: u(r.venmo),
    cashapp: u(r.cashapp),
    paypal: u(r.paypal),
  }
}

function toLoan(r: Row): LoanRecord {
  return {
    id: r.id,
    createdBy: r.created_by,
    creatorRole: r.creator_role,
    lenderId: r.lender_id,
    borrowerId: r.borrower_id,
    counterpartyName: r.counterparty_name,
    counterpartyContact: u(r.counterparty_contact),
    amountCents: Number(r.amount_cents),
    startDate: r.start_date,
    dueDate: u(r.due_date),
    description: u(r.description),
    agreement: r.agreement,
    declineReason: u(r.decline_reason),
    forgivenCents: Number(r.forgiven_cents),
    disputed: r.disputed,
    disputeReason: u(r.dispute_reason),
    disputedBy: u(r.disputed_by),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

export class LiveRepo implements Repo {
  readonly mode = 'live' as const

  private async uid(): Promise<string> {
    const { data } = await supabase.auth.getUser()
    if (!data.user) throw new LedgerError('Sign in first.')
    return data.user.id
  }

  async load(): Promise<Snapshot> {
    const uid = await this.uid()
    const [profiles, loans, payments, proposals, nudges, activity] = await Promise.all([
      supabase.from('profiles').select('*'),
      supabase.from('loans').select('*').order('updated_at', { ascending: false }),
      supabase.from('payments').select('*'),
      supabase.from('proposals').select('*'),
      supabase.from('nudges').select('*'),
      supabase.from('activity').select('*').order('created_at', { ascending: false }).limit(500),
    ])
    for (const res of [profiles, loans, payments, proposals, nudges, activity]) if (res.error) fail(res.error)

    const members = (profiles.data ?? []).map(toMember)
    const me = members.find((m) => m.id === uid) ?? { id: uid, fullName: 'You' }
    const loanRecords = (loans.data ?? []).map(toLoan)

    // Keep the live invite link on pending loans I created, so I can re-share it.
    await Promise.all(
      loanRecords
        .filter((l) => l.agreement === 'pending' && l.createdBy === uid)
        .map(async (l) => {
          const { data } = await supabase.rpc('my_invite_token', { p_loan_id: l.id })
          if (data) l.inviteToken = data as string
        }),
    )

    return {
      me,
      members,
      loans: loanRecords,
      payments: (payments.data ?? []).map((r: Row) => ({
        id: r.id,
        loanId: r.loan_id,
        amountCents: Number(r.amount_cents),
        paidOn: r.paid_on,
        method: u(r.method) as PaymentMethod | undefined,
        note: u(r.note),
        loggedBy: r.logged_by,
        status: r.status,
        respondedBy: u(r.responded_by),
        respondedAt: u(r.responded_at),
        rejectReason: u(r.reject_reason),
        createdAt: r.created_at,
      })),
      proposals: (proposals.data ?? []).map((r: Row) => ({
        id: r.id,
        loanId: r.loan_id,
        kind: r.kind,
        newDueDate: u(r.new_due_date),
        newAmountCents: r.new_amount_cents == null ? undefined : Number(r.new_amount_cents),
        message: u(r.message),
        proposedBy: r.proposed_by,
        status: r.status,
        createdAt: r.created_at,
        respondedAt: u(r.responded_at),
      })),
      nudges: (nudges.data ?? []).map((r: Row) => ({
        id: r.id,
        loanId: r.loan_id,
        sentBy: r.sent_by,
        tone: r.tone,
        message: r.message,
        createdAt: r.created_at,
      })),
      activity: (activity.data ?? []).map((r: Row) => ({
        id: r.id,
        loanId: r.loan_id,
        actorId: r.actor_id,
        kind: r.kind as ActivityKind,
        detail: r.detail,
        amountCents: r.amount_cents == null ? undefined : Number(r.amount_cents),
        createdAt: r.created_at,
      })),
    }
  }

  async createLoan(_a: string, input: NewLoanInput) {
    const { data, error } = await supabase.rpc('create_loan', {
      p_my_role: input.myRole,
      p_counterparty_name: input.counterpartyName,
      p_amount_cents: input.amountCents,
      p_start_date: input.startDate,
      p_due_date: input.dueDate || null,
      p_description: input.description || null,
      p_counterparty_contact: input.counterpartyContact || null,
    })
    if (error) fail(error)
    return { loanId: data.loan_id as string, inviteToken: (data.invite_token as string | null) ?? null }
  }

  async getInvite(_a: string, token: string): Promise<InvitePreview | null> {
    const { data, error } = await supabase.rpc('get_invite', { p_token: token })
    if (error) fail(error)
    if (!data) return null
    return {
      token: data.token,
      loanId: data.loan_id,
      fromName: data.from_name,
      yourRole: data.your_role,
      amountCents: Number(data.amount_cents),
      startDate: data.start_date,
      dueDate: u(data.due_date),
      description: u(data.description),
      agreement: data.agreement,
      confirmedPaidCents: Number(data.confirmed_paid_cents),
    }
  }

  async acceptInvite(_a: string, token: string) {
    const { data, error } = await supabase.rpc('accept_invite', { p_token: token })
    if (error) fail(error)
    return { loanId: data as string }
  }

  async declineInvite(_a: string, token: string, reason?: string) {
    const { error } = await supabase.rpc('decline_invite', { p_token: token, p_reason: reason || null })
    if (error) fail(error)
  }

  async respondToLoan(_a: string, loanId: string, accept: boolean, reason?: string) {
    const { error } = await supabase.rpc('respond_loan', { p_loan_id: loanId, p_accept: accept, p_reason: reason || null })
    if (error) fail(error)
  }

  async cancelLoan(_a: string, loanId: string) {
    const { error } = await supabase.rpc('cancel_loan', { p_loan_id: loanId })
    if (error) fail(error)
  }

  async resendLoan(_a: string, loanId: string) {
    const { data, error } = await supabase.rpc('resend_loan', { p_loan_id: loanId })
    if (error) fail(error)
    return { inviteToken: (data as string | null) ?? null }
  }

  async logPayment(_a: string, loanId: string, input: NewPaymentInput) {
    const { error } = await supabase.rpc('log_payment', {
      p_loan_id: loanId,
      p_amount_cents: input.amountCents,
      p_paid_on: input.paidOn,
      p_method: input.method ?? null,
      p_note: input.note || null,
    })
    if (error) fail(error)
  }

  async respondPayment(_a: string, paymentId: string, confirm: boolean, reason?: string) {
    const { error } = await supabase.rpc('respond_payment', { p_payment_id: paymentId, p_confirm: confirm, p_reason: reason || null })
    if (error) fail(error)
  }

  async proposeChange(_a: string, loanId: string, input: NewProposalInput) {
    const { error } = await supabase.rpc('propose_change', {
      p_loan_id: loanId,
      p_kind: input.kind,
      p_new_due_date: input.kind === 'due_date' ? input.newDueDate : null,
      p_new_amount_cents: input.kind === 'amount' ? input.newAmountCents : null,
      p_message: input.message || null,
    })
    if (error) fail(error)
  }

  async respondProposal(_a: string, proposalId: string, accept: boolean) {
    const { error } = await supabase.rpc('respond_proposal', { p_proposal_id: proposalId, p_accept: accept })
    if (error) fail(error)
  }

  async withdrawProposal(_a: string, proposalId: string) {
    const { error } = await supabase.rpc('withdraw_proposal', { p_proposal_id: proposalId })
    if (error) fail(error)
  }

  async forgiveRest(_a: string, loanId: string) {
    const { error } = await supabase.rpc('forgive_rest', { p_loan_id: loanId })
    if (error) fail(error)
  }

  async setDispute(_a: string, loanId: string, disputed: boolean, reason?: string) {
    const { error } = await supabase.rpc('set_dispute', { p_loan_id: loanId, p_disputed: disputed, p_reason: reason || null })
    if (error) fail(error)
  }

  async sendNudge(_a: string, loanId: string, tone: ReminderTone) {
    const snap = await this.load()
    const loan = snap.loans.find((l) => l.id === loanId)
    const today = todayISO()
    const v = loan ? buildLoanView(snap, loan, snap.me.id, today) : null
    if (!v) throw new LedgerError('That loan doesn’t exist or you’re not on it.')
    const message = nudgeMessage(tone, {
      borrowerName: v.counterparty.name,
      lenderName: snap.me.fullName,
      outstandingCents: v.outstandingCents,
      dueDate: v.loan.dueDate,
      description: v.loan.description,
      today,
    })
    const { error } = await supabase.rpc('send_nudge', { p_loan_id: loanId, p_tone: tone, p_message: message })
    if (error) fail(error)
    return { message }
  }

  async updateProfile(_a: string, fields: Partial<Omit<Member, 'id'>>) {
    const uid = await this.uid()
    const patch: Row = { updated_at: new Date().toISOString() }
    if (fields.fullName !== undefined) patch.full_name = fields.fullName.trim()
    if (fields.phone !== undefined) patch.phone = fields.phone.trim() || null
    if (fields.venmo !== undefined) patch.venmo = fields.venmo.trim() || null
    if (fields.cashapp !== undefined) patch.cashapp = fields.cashapp.trim() || null
    if (fields.paypal !== undefined) patch.paypal = fields.paypal.trim() || null
    const { error } = await supabase.from('profiles').update(patch).eq('id', uid)
    if (error) fail(error)
  }
}
