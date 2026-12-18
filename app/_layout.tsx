import { useEffect, useState } from 'react'
import { View, StyleSheet } from 'react-native'
import { Stack, useRouter, useSegments } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { auth } from '@/lib/auth'
import { app, useAppState } from '@/lib/store'
import { pendingInvite } from '@/lib/pendingInvite'
import { Toast } from '@/components/ui'
import { theme } from '@/lib/theme'
import { useFrameworkReady } from '@/hooks/useFrameworkReady'

// Screens a signed-out person may open (welcome, sign in, invite preview).
const PUBLIC_SEGMENTS = new Set(['auth', 'invite'])

export default function RootLayout() {
  useFrameworkReady()
  const segments = useSegments()
  const router = useRouter()
  const [session, setSession] = useState(auth.getSession())
  const [authReady, setAuthReady] = useState(auth.isReady())
  const { toast } = useAppState()

  // Follow sign-in / sign-out and load that person's loans.
  useEffect(() => {
    const sub = auth.onAuthStateChange((s) => {
      setSession(s)
      setAuthReady(true)
      if (s) app.signedIn(s.user)
      else app.signedOut()
    })
    return () => {
      sub.dispose()
    }
  }, [])

  // Route guard.
  useEffect(() => {
    if (!authReady) return
    const first = segments[0] as string | undefined
    const inAuth = first === 'auth'
    const isPublic = first !== undefined && PUBLIC_SEGMENTS.has(first)
    if (session && inAuth) {
      const token = pendingInvite.take()
      router.replace(token ? `/invite/${token}` : '/(tabs)')
    } else if (!session && !isPublic) {
      router.replace('/auth/welcome')
    }
  }, [session, authReady, segments])

  return (
    <View style={styles.root}>
      <Stack
        screenOptions={{
          headerShown: false,
          headerStyle: { backgroundColor: theme.colors.background },
          headerTitleStyle: { fontWeight: '800', color: theme.colors.ink },
          headerTintColor: theme.colors.primaryDark,
          headerShadowVisible: false,
          contentStyle: { backgroundColor: theme.colors.background },
        }}>
        <Stack.Screen name="auth" />
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="loan/[id]" options={{ headerShown: true, title: 'Loan' }} />
        <Stack.Screen name="loan/new" options={{ headerShown: true, title: 'New loan', presentation: 'modal' }} />
        <Stack.Screen name="person/[key]" options={{ headerShown: true, title: 'Person' }} />
        <Stack.Screen name="invite/[token]" options={{ headerShown: true, title: 'Invite' }} />
        <Stack.Screen name="settings" options={{ headerShown: true, title: 'Settings' }} />
        <Stack.Screen name="+not-found" />
      </Stack>
      {toast ? <Toast key={toast.id} id={toast.id} text={toast.text} /> : null}
      <StatusBar style="dark" />
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.background },
})
