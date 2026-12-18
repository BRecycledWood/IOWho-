// App-wide state: which backend, who is viewing, the latest snapshot, and the
// actions screens call. Every action refreshes the snapshot afterwards so both
// sides of a loan stay in sync.

import { useSyncExternalStore, useMemo } from 'react'
import { hasSupabase } from '@/lib/supabase'
import { DemoRepo, DEMO_ME } from '@/lib/repo/demo'
import { LiveRepo } from '@/lib/repo/live'
import type { Repo } from '@/lib/repo/types'
import {
  buildLoanView,
  needsFor,
  peopleFrom,
  todayISO,
  totalsFor,
  type LoanView,
} from '@/lib/ledger'
import type {
  Member,
  NewLoanInput,
  NewPaymentInput,
  NewProposalInput,
  ReminderTone,
  Snapshot,
  User,
} from '@/types/app'

interface State {
  user: User | null
  viewerId: string | null
  snapshot: Snapshot | null
  loading: boolean
  error: string | null
  toast: { id: number; text: string } | null
  version: number
}

const demo = hasSupabase ? null : new DemoRepo()
const repo: Repo = hasSupabase ? new LiveRepo() : demo!

let state: State = { user: null, viewerId: null, snapshot: null, loading: false, error: null, toast: null, version: 0 }
const listeners = new Set<() => void>()

function set(patch: Partial<State>) {
  state = { ...state, ...patch, version: state.version + 1 }
  listeners.forEach((l) => l())
}

function subscribe(l: () => void) {
  listeners.add(l)
  return () => listeners.delete(l)
}

let toastSeq = 0
let toastTimer: ReturnType<typeof setTimeout> | null = null

export const app = {
  mode: repo.mode,

  async signedIn(user: User) {
    if (demo) demo.setMyName(user.fullName)
    set({ user, viewerId: demo ? DEMO_ME : user.id, snapshot: null })
    await app.refresh()
  },

  signedOut() {
    set({ user: null, viewerId: null, snapshot: null, error: null })
  },

  async refresh() {
    if (!state.viewerId) return
    set({ loading: true })
    try {
      const snapshot = await repo.load(state.viewerId)
      set({ snapshot, loading: false, error: null })
    } catch (e) {
      set({ loading: false, error: e instanceof Error ? e.message : 'Couldn’t load your loans.' })
    }
  },

  toast(text: string) {
    if (toastTimer) clearTimeout(toastTimer)
    set({ toast: { id: ++toastSeq, text } })
    toastTimer = setTimeout(() => set({ toast: null }), 3200)
  },

  /** Run a write, then reload. Throws the friendly error for the screen to show. */
  async run<T>(fn: (actorId: string) => Promise<T>, success?: string): Promise<T> {
    const actor = state.viewerId
    if (!actor) throw new Error('Sign in first.')
    const out = await fn(actor)
    await app.refresh()
    if (success) app.toast(success)
    return out
  },

  // ---- Demo only: act as someone else to see their side.
  demoPeople(): Member[] {
    return demo ? demo.demoPeople() : []
  },
  async viewAs(memberId: string) {
    if (!demo) return
    set({ viewerId: memberId, snapshot: null })
    await app.refresh()
  },
  async resetDemo() {
    if (!demo) return
    demo.reset(state.user?.fullName)
    set({ viewerId: DEMO_ME, snapshot: null })
    await app.refresh()
  },

  // ---- Actions
  createLoan: (input: NewLoanInput) => app.run((a) => repo.createLoan(a, input)),
  getInvite: (token: string) => repo.getInvite(state.viewerId ?? '', token),
  acceptInvite: (token: string) => app.run((a) => repo.acceptInvite(a, token), 'You’re both on the same page now.'),
  declineInvite: (token: string, reason?: string) => app.run((a) => repo.declineInvite(a, token, reason), 'Declined. They’ll see your note.'),
  respondToLoan: (loanId: string, accept: boolean, reason?: string) =>
    app.run((a) => repo.respondToLoan(a, loanId, accept, reason), accept ? 'Loan confirmed.' : 'Declined. They’ll see your note.'),
  cancelLoan: (loanId: string) => app.run((a) => repo.cancelLoan(a, loanId), 'Loan withdrawn.'),
  resendLoan: (loanId: string) => app.run((a) => repo.resendLoan(a, loanId), 'Sent again.'),
  logPayment: (loanId: string, input: NewPaymentInput, success: string) => app.run((a) => repo.logPayment(a, loanId, input), success),
  respondPayment: (paymentId: string, confirm: boolean, reason?: string) =>
    app.run((a) => repo.respondPayment(a, paymentId, confirm, reason), confirm ? 'Payment confirmed.' : 'Marked as not received.'),
  proposeChange: (loanId: string, input: NewProposalInput) => app.run((a) => repo.proposeChange(a, loanId, input), 'Request sent.'),
  respondProposal: (proposalId: string, accept: boolean) =>
    app.run((a) => repo.respondProposal(a, proposalId, accept), accept ? 'Change accepted.' : 'Change declined.'),
  withdrawProposal: (proposalId: string) => app.run((a) => repo.withdrawProposal(a, proposalId), 'Request withdrawn.'),
  forgiveRest: (loanId: string) => app.run((a) => repo.forgiveRest(a, loanId), 'Forgiven. That’s generous.'),
  setDispute: (loanId: string, disputed: boolean, reason?: string) =>
    app.run((a) => repo.setDispute(a, loanId, disputed, reason), disputed ? 'Flagged. They’ll see your note.' : 'Marked as sorted.'),
  sendNudge: (loanId: string, tone: ReminderTone) => app.run((a) => repo.sendNudge(a, loanId, tone), 'Reminder sent.'),
  updateProfile: (fields: Partial<Omit<Member, 'id'>>) => app.run((a) => repo.updateProfile(a, fields), 'Saved.'),
}

export function useAppState(): State {
  return useSyncExternalStore(subscribe, () => state, () => state)
}

export interface Derived {
  state: State
  me: Member | null
  viewerId: string | null
  isDemo: boolean
  /** In demo mode, true when viewing as someone other than yourself. */
  actingAsOther: boolean
  views: LoanView[]
  needs: ReturnType<typeof needsFor>
  totals: ReturnType<typeof totalsFor>
  people: ReturnType<typeof peopleFrom>
  today: string
}

export function useApp(): Derived {
  const s = useAppState()
  return useMemo(() => {
    const today = todayISO()
    const snap = s.snapshot
    const viewerId = s.viewerId
    const views = snap && viewerId
      ? snap.loans
          .map((l) => buildLoanView(snap, l, viewerId, today))
          .filter((v): v is LoanView => v !== null)
          .sort((a, b) => b.loan.updatedAt.localeCompare(a.loan.updatedAt))
      : []
    return {
      state: s,
      me: snap?.me ?? null,
      viewerId,
      isDemo: repo.mode === 'demo',
      actingAsOther: repo.mode === 'demo' && viewerId !== null && viewerId !== DEMO_ME,
      views,
      needs: viewerId ? needsFor(views, viewerId) : [],
      totals: totalsFor(views),
      people: peopleFrom(views),
      today,
    }
  }, [s.version])
}

export function useLoan(loanId: string | undefined): LoanView | undefined {
  const { views } = useApp()
  return views.find((v) => v.loan.id === loanId)
}
