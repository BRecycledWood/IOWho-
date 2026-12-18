import type {
  InvitePreview,
  Member,
  NewLoanInput,
  NewPaymentInput,
  NewProposalInput,
  ReminderTone,
  Snapshot,
} from '@/types/app'

/**
 * One interface, two backends:
 *  - demo: in-memory, seeded, with a "View as" switch to act as the other person
 *  - live: Supabase tables + server functions (supabase/migrations)
 *
 * Every call acts as `actorId`. In live mode the server ignores it and uses the
 * signed-in user; in demo mode it is whoever "View as" is set to.
 */
export interface Repo {
  readonly mode: 'demo' | 'live'
  load(actorId: string): Promise<Snapshot>
  createLoan(actorId: string, input: NewLoanInput): Promise<{ loanId: string; inviteToken: string | null }>
  getInvite(actorId: string, token: string): Promise<InvitePreview | null>
  acceptInvite(actorId: string, token: string): Promise<{ loanId: string }>
  declineInvite(actorId: string, token: string, reason?: string): Promise<void>
  respondToLoan(actorId: string, loanId: string, accept: boolean, reason?: string): Promise<void>
  cancelLoan(actorId: string, loanId: string): Promise<void>
  resendLoan(actorId: string, loanId: string): Promise<{ inviteToken: string | null }>
  logPayment(actorId: string, loanId: string, input: NewPaymentInput): Promise<void>
  respondPayment(actorId: string, paymentId: string, confirm: boolean, reason?: string): Promise<void>
  proposeChange(actorId: string, loanId: string, input: NewProposalInput): Promise<void>
  respondProposal(actorId: string, proposalId: string, accept: boolean): Promise<void>
  withdrawProposal(actorId: string, proposalId: string): Promise<void>
  forgiveRest(actorId: string, loanId: string): Promise<void>
  setDispute(actorId: string, loanId: string, disputed: boolean, reason?: string): Promise<void>
  sendNudge(actorId: string, loanId: string, tone: ReminderTone): Promise<{ message: string }>
  updateProfile(actorId: string, fields: Partial<Omit<Member, 'id'>>): Promise<void>
}
