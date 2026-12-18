// IOWho? domain types — two-sided model.
//
// A loan is ONE shared record with two seats: lender and borrower. Whoever
// creates it fills their own seat; the other seat is filled when the other
// person accepts the invite. Money is stored in whole cents.

export type Cents = number
export type Role = 'lender' | 'borrower'

/** Where the two people are on agreeing to the loan itself. */
export type Agreement = 'pending' | 'accepted' | 'declined' | 'cancelled'

/** Display status, worked out by lib/ledger.ts — never stored. */
export type LoanStatus =
  | 'pending'
  | 'declined'
  | 'cancelled'
  | 'active'
  | 'partially-paid'
  | 'overdue'
  | 'paid-in-full'
  | 'forgiven'

export type PaymentStatus = 'pending' | 'confirmed' | 'rejected'

export type PaymentMethod =
  | 'cash'
  | 'bank-transfer'
  | 'venmo'
  | 'cash-app'
  | 'zelle'
  | 'paypal'
  | 'check'
  | 'other'

export type ProposalKind = 'due_date' | 'amount'
export type ProposalStatus = 'open' | 'accepted' | 'declined' | 'withdrawn'
export type ReminderTone = 'friendly' | 'direct' | 'playful'

export type ActivityKind =
  | 'loan_created'
  | 'loan_accepted'
  | 'loan_declined'
  | 'loan_cancelled'
  | 'payment_logged'
  | 'payment_confirmed'
  | 'payment_rejected'
  | 'proposal_made'
  | 'proposal_accepted'
  | 'proposal_declined'
  | 'proposal_withdrawn'
  | 'forgiven'
  | 'dispute_opened'
  | 'dispute_resolved'
  | 'nudge_sent'

export interface Member {
  id: string
  fullName: string
  email?: string
  phone?: string
  venmo?: string
  cashapp?: string
  paypal?: string
}

export interface LoanRecord {
  id: string
  createdBy: string
  creatorRole: Role
  lenderId: string | null
  borrowerId: string | null
  /** Name the creator typed for the other person (used until they join). */
  counterpartyName: string
  counterpartyContact?: string
  amountCents: Cents
  startDate: string // YYYY-MM-DD
  dueDate?: string // YYYY-MM-DD
  description?: string
  agreement: Agreement
  declineReason?: string
  forgivenCents: Cents
  disputed: boolean
  disputeReason?: string
  disputedBy?: string
  inviteToken?: string
  createdAt: string // ISO timestamp
  updatedAt: string
}

export interface PaymentRecord {
  id: string
  loanId: string
  amountCents: Cents
  paidOn: string // YYYY-MM-DD
  method?: PaymentMethod
  note?: string
  loggedBy: string
  status: PaymentStatus
  respondedBy?: string
  respondedAt?: string
  rejectReason?: string
  createdAt: string
}

export interface ProposalRecord {
  id: string
  loanId: string
  kind: ProposalKind
  newDueDate?: string
  newAmountCents?: Cents
  message?: string
  proposedBy: string
  status: ProposalStatus
  createdAt: string
  respondedAt?: string
}

export interface NudgeRecord {
  id: string
  loanId: string
  sentBy: string
  tone: ReminderTone
  message: string
  createdAt: string
}

export interface ActivityRecord {
  id: string
  loanId: string
  actorId: string
  kind: ActivityKind
  /** Text that follows the actor's name, e.g. "logged a $50.00 payment". */
  detail: string
  amountCents?: Cents
  createdAt: string
}

/** Everything one signed-in person can see. */
export interface Snapshot {
  me: Member
  members: Member[]
  loans: LoanRecord[]
  payments: PaymentRecord[]
  proposals: ProposalRecord[]
  nudges: NudgeRecord[]
  activity: ActivityRecord[]
}

/** What an invite link shows before the person joins. */
export interface InvitePreview {
  token: string
  loanId: string
  fromName: string
  /** The role the person opening the invite would take. */
  yourRole: Role
  amountCents: Cents
  startDate: string
  dueDate?: string
  description?: string
  agreement: Agreement
  confirmedPaidCents: Cents
}

export interface NewLoanInput {
  myRole: Role
  counterpartyName: string
  counterpartyContact?: string
  /** Link straight to a known member instead of sending an invite link. */
  counterpartyId?: string
  amountCents: Cents
  startDate: string
  dueDate?: string
  description?: string
}

export interface NewPaymentInput {
  amountCents: Cents
  paidOn: string
  method?: PaymentMethod
  note?: string
}

export interface NewProposalInput {
  kind: ProposalKind
  newDueDate?: string
  newAmountCents?: Cents
  message?: string
}

export interface User {
  id: string
  email: string
  fullName: string
}
