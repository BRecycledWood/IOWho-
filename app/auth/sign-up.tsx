import { useState } from 'react'
import { View, Text, ScrollView, StyleSheet } from 'react-native'
import { router } from 'expo-router'
import { auth } from '@/lib/auth'
import { theme } from '@/lib/theme'
import { Input } from '@/components/Input'
import { Button } from '@/components/Button'
import { Banner, ErrorText } from '@/components/ui'

export default function SignUp() {
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [checkEmail, setCheckEmail] = useState(false)

  async function handleSignUp() {
    setLoading(true)
    setError(null)
    const res = await auth.signUp(email, password, fullName)
    setLoading(false)
    if (res.error) setError(res.error)
    else if (res.needsConfirmation) setCheckEmail(true)
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text style={styles.brand}>IOWho?</Text>
      <Text style={styles.title}>Track the tab</Text>
      <Text style={styles.subtitle}>
        {auth.mode === 'demo' ? 'Demo mode: use any email and password.' : 'Friends see your name when you share a loan.'}
      </Text>
      {checkEmail ? (
        <Banner tone="good" title="Check your email">
          We sent you a link to confirm your account. Open it, then come back and log in.
        </Banner>
      ) : null}
      <Input label="Your name" value={fullName} onChangeText={setFullName} autoCapitalize="words" placeholder="e.g. Brad Kerwood" />
      <Input label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" placeholder="you@example.com" />
      <Input label="Password" value={password} onChangeText={setPassword} secureTextEntry placeholder="At least 6 characters" />
      <ErrorText>{error}</ErrorText>
      <Button title="Create account" onPress={handleSignUp} loading={loading} />
      <View style={{ height: 8 }} />
      <Button title="Already have an account? Log in" variant="ghost" onPress={() => router.replace('/auth/sign-in')} />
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
