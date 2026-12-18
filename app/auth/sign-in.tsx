import { useState } from 'react'
import { View, Text, ScrollView, StyleSheet } from 'react-native'
import { router } from 'expo-router'
import { auth } from '@/lib/auth'
import { theme } from '@/lib/theme'
import { Input } from '@/components/Input'
import { Button } from '@/components/Button'
import { ErrorText } from '@/components/ui'

export default function SignIn() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSignIn() {
    setLoading(true)
    setError(null)
    const res = await auth.signIn(email, password)
    setLoading(false)
    if (res.error) setError(res.error)
    // On success the root layout routes to Home (or back to a pending invite).
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text style={styles.brand}>IOWho?</Text>
      <Text style={styles.title}>Welcome back</Text>
      <Text style={styles.subtitle}>
        {auth.mode === 'demo' ? 'Demo mode: any email and password work.' : 'Sign in to see who owes who.'}
      </Text>
      <Input label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" placeholder="you@example.com" />
      <Input label="Password" value={password} onChangeText={setPassword} secureTextEntry placeholder="Your password" />
      <ErrorText>{error}</ErrorText>
      <Button title="Log in" onPress={handleSignIn} loading={loading} />
      <View style={{ height: 8 }} />
      <Button title="New here? Create an account" variant="ghost" onPress={() => router.replace('/auth/sign-up')} />
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.colors.background },
  content: { padding: 24, paddingTop: 64, maxWidth: 480, width: '100%', alignSelf: 'center' },
  brand: { fontSize: 18, fontWeight: '900', color: theme.colors.primary, marginBottom: 24 },
  title: { fontSize: 28, fontWeight: '900', color: theme.colors.ink },
  subtitle: { fontSize: 15, color: theme.colors.inkSoft, marginTop: 6, marginBottom: 24 },
})
