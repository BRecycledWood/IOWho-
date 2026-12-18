import { supabase, hasSupabase } from './supabase'
import type { User } from '@/types/app'

type Session = { user: User } | null
type SessionListener = (session: Session) => void

export const DEMO_USER_ID = 'u-me'

let session: Session = null
let ready = !hasSupabase // demo mode has nothing to restore
const listeners = new Set<SessionListener>()

function notify() {
  listeners.forEach((listener) => listener(session))
}

function fromSupabaseUser(u: { id: string; email?: string | null; user_metadata?: Record<string, unknown> } | null): Session {
  if (!u) return null
  const email = u.email ?? ''
  const fullName = (u.user_metadata?.full_name as string | undefined) || email.split('@')[0] || 'You'
  return { user: { id: u.id, email, fullName } }
}

// Live mode: restore a saved session and follow Supabase's auth events.
if (hasSupabase) {
  supabase.auth.getSession().then(({ data }) => {
    session = fromSupabaseUser(data.session?.user ?? null)
    ready = true
    notify()
  })
  supabase.auth.onAuthStateChange((_event, s) => {
    session = fromSupabaseUser(s?.user ?? null)
    ready = true
    notify()
  })
}

export const auth = {
  mode: (hasSupabase ? 'live' : 'demo') as 'live' | 'demo',

  getSession: (): Session => session,
  isReady: (): boolean => ready,

  onAuthStateChange: (listener: SessionListener) => {
    listeners.add(listener)
    if (ready) listener(session)
    return { dispose: () => listeners.delete(listener) }
  },

  async signIn(email: string, password: string): Promise<{ error: string | null }> {
    try {
      if (!email.trim() || !password) return { error: 'Enter your email and password.' }
      if (hasSupabase) {
        const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
        if (error) return { error: error.message }
        session = fromSupabaseUser(data.user)
        notify()
        return { error: null }
      }
      // Demo mode — any credentials work, so the app is fully usable offline.
      await new Promise((resolve) => setTimeout(resolve, 300))
      const name = email.split('@')[0]
      session = { user: { id: DEMO_USER_ID, email, fullName: name.charAt(0).toUpperCase() + name.slice(1) } }
      notify()
      return { error: null }
    } catch (e) {
      return { error: e instanceof Error ? e.message : 'Sign in failed' }
    }
  },

  async signUp(email: string, password: string, fullName: string): Promise<{ error: string | null; needsConfirmation?: boolean }> {
    try {
      if (!fullName.trim()) return { error: 'Add your name so friends know it’s you.' }
      if (!email.trim() || password.length < 6) return { error: 'Use an email and a password of at least 6 characters.' }
      if (hasSupabase) {
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { data: { full_name: fullName.trim() } },
        })
        if (error) return { error: error.message }
        if (!data.session) return { error: null, needsConfirmation: true }
        session = fromSupabaseUser(data.user)
        notify()
        return { error: null }
      }
      await new Promise((resolve) => setTimeout(resolve, 300))
      session = { user: { id: DEMO_USER_ID, email, fullName: fullName.trim() } }
      notify()
      return { error: null }
    } catch (e) {
      return { error: e instanceof Error ? e.message : 'Sign up failed' }
    }
  },

  async signOut(): Promise<void> {
    if (hasSupabase) await supabase.auth.signOut()
    session = null
    notify()
  },
}

export type { User }
