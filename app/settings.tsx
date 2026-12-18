import { useEffect, useState } from 'react'
import { View, Text, ScrollView, StyleSheet } from 'react-native'
import { router } from 'expo-router'
import { theme } from '@/lib/theme'
import { app, useApp } from '@/lib/store'
import { auth } from '@/lib/auth'
import { Input } from '@/components/Input'
import { Button } from '@/components/Button'
import { SectionHeader } from '@/components/SectionHeader'
import { Banner, ErrorText } from '@/components/ui'
import { DemoBar } from '@/components/DemoBar'

export default function SettingsScreen() {
  const { me, isDemo, actingAsOther } = useApp()
  const [fullName, setFullName] = useState('')
  const [phone, setPhone] = useState('')
  const [venmo, setVenmo] = useState('')
  const [cashapp, setCashapp] = useState('')
  const [paypal, setPaypal] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const session = auth.getSession()

  useEffect(() => {
    if (!me) return
    setFullName(me.fullName)
    setPhone(me.phone ?? '')
    setVenmo(me.venmo ?? '')
    setCashapp(me.cashapp ?? '')
    setPaypal(me.paypal ?? '')
  }, [me?.id])

  const save = async () => {
    if (!fullName.trim()) {
      setError('Your name can’t be empty.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await app.updateProfile({ fullName, phone, venmo, cashapp, paypal })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t save.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <View style={styles.container}>
      <DemoBar />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {isDemo ? (
          <Banner
            tone="info"
            title="You’re in demo mode"
            actions={
              <>
                {actingAsOther ? <Button title="Back to my side" variant="outline" onPress={() => app.viewAs('u-me')} /> : null}
                <Button title="Reset demo data" variant="ghost" onPress={() => app.resetDemo()} />
              </>
            }>
            Everything stays on this device and resets when the app restarts. Use “View as…” at the top to act as the other person on a loan. Add Supabase keys to go live (see README).
          </Banner>
        ) : null}

        <View style={styles.section}>
          <SectionHeader title="Your profile" subtitle={actingAsOther ? `Editing ${me?.fullName}’s demo profile` : session?.user.email} />
          <Input label="Name" value={fullName} onChangeText={setFullName} autoCapitalize="words" />
          <Input label="Phone (optional, only you see it)" value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
        </View>

        <View style={styles.section}>
          <SectionHeader title="How people can pay you" subtitle="Borrowers get one-tap buttons that open these apps with the amount filled in" />
          <Input label="Venmo username" value={venmo} onChangeText={setVenmo} placeholder="@yourname" autoCapitalize="none" />
          <Input label="Cash App $cashtag" value={cashapp} onChangeText={setCashapp} placeholder="$yourname" autoCapitalize="none" />
          <Input label="PayPal.me username" value={paypal} onChangeText={setPaypal} placeholder="yourname" autoCapitalize="none" />
        </View>

        <ErrorText>{error}</ErrorText>
        <Button title="Save" onPress={save} loading={busy} />

        <View style={styles.section}>
          <SectionHeader title="About" />
          <Text style={styles.about}>
            IOWho? keeps one shared record of money between friends. It never moves, holds or checks money. Payments count once the person who received them confirms.
          </Text>
        </View>

        <Button
          title="Sign out"
          variant="outline"
          onPress={async () => {
            await auth.signOut()
            router.replace('/auth/welcome')
          }}
        />
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.colors.background },
  content: { padding: 16, paddingBottom: 48, maxWidth: 640, width: '100%', alignSelf: 'center' },
  section: { marginTop: 8, marginBottom: 16 },
  about: { fontSize: 14, color: theme.colors.inkSoft, lineHeight: 21 },
})
