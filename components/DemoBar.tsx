import { useState } from 'react'
import { View, Text, StyleSheet, Pressable } from 'react-native'
import { Users } from 'lucide-react-native'
import { theme } from '@/lib/theme'
import { app, useApp } from '@/lib/store'
import { Sheet } from '@/components/ui'
import { Avatar } from '@/components/Avatar'
import { DEMO_ME } from '@/lib/repo/demo'

/**
 * Demo mode only: a strip that says whose side you're seeing, with a switch
 * to act as the other person. This is how you try both sides of a loan.
 */
export function DemoBar() {
  const { isDemo, me, actingAsOther } = useApp()
  const [open, setOpen] = useState(false)
  if (!isDemo || !me) return null
  const people = app.demoPeople()

  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        style={[styles.bar, actingAsOther && styles.barOther]}
        accessibilityRole="button"
        accessibilityLabel="Switch whose side you're viewing">
        <Users size={15} color={actingAsOther ? theme.colors.white : theme.colors.primaryDark} />
        <Text style={[styles.text, actingAsOther && styles.textOther]} numberOfLines={1}>
          {actingAsOther ? `Viewing as ${me.fullName}` : 'Demo · Viewing as you'}
        </Text>
        <Text style={[styles.link, actingAsOther && styles.textOther]}>{actingAsOther ? 'Switch back' : 'View as…'}</Text>
      </Pressable>
      <Sheet
        visible={open}
        onClose={() => setOpen(false)}
        title="View as"
        subtitle="Act as another person to see their side of the same loans. Changes you make as them show up on your side too.">
        {people.map((p) => {
          const current = p.id === me.id
          return (
            <Pressable
              key={p.id}
              onPress={async () => {
                setOpen(false)
                await app.viewAs(p.id)
              }}
              style={[styles.person, current && styles.personCurrent]}
              accessibilityRole="button">
              <Avatar name={p.fullName} size={36} />
              <Text style={styles.personName}>
                {p.fullName}
                {p.id === DEMO_ME ? ' (you)' : ''}
              </Text>
              {current ? <Text style={styles.current}>Viewing</Text> : null}
            </Pressable>
          )
        })}
      </Sheet>
    </>
  )
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 8,
    backgroundColor: theme.colors.primarySoft,
    borderBottomWidth: 1,
    borderBottomColor: '#E1D6EC',
  },
  barOther: { backgroundColor: theme.colors.primary, borderBottomColor: theme.colors.primaryDark },
  text: { flex: 1, fontSize: 13, fontWeight: '700', color: theme.colors.primaryDark },
  textOther: { color: theme.colors.white },
  link: { fontSize: 13, fontWeight: '800', color: theme.colors.primary, textDecorationLine: 'underline' },
  person: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 12,
    marginBottom: 6,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  personCurrent: { borderColor: theme.colors.primary, backgroundColor: theme.colors.primarySoft },
  personName: { flex: 1, fontSize: 15, fontWeight: '700', color: theme.colors.ink },
  current: { fontSize: 12, fontWeight: '800', color: theme.colors.primary },
})
