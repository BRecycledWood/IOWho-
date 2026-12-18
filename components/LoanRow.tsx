import { View, Text, Pressable, StyleSheet } from 'react-native'
import { theme } from '@/lib/theme'
import { Avatar } from '@/components/Avatar'
import { StatusBadge } from '@/components/StatusBadge'
import { directionLabel, formatCents, isOpen, shortDate, type LoanView } from '@/lib/ledger'

interface LoanRowProps {
  view: LoanView
  onPress: () => void
}

export function LoanRow({ view: v, onPress }: LoanRowProps) {
  const isLender = v.role === 'lender'
  const open = isOpen(v.status) || v.status === 'pending'
  const amount = open ? v.outstandingCents : v.amountCents
  const amountColor = !open ? theme.colors.inkMuted : isLender ? theme.colors.success : theme.colors.amber
  const sub = v.loan.description ?? (v.loan.dueDate ? `Due ${shortDate(v.loan.dueDate)}` : 'No due date')

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.container, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={`${directionLabel(v)} ${formatCents(v.amountCents)}`}>
      <Avatar name={v.counterparty.name} size={42} />
      <View style={styles.body}>
        <View style={styles.headerRow}>
          <Text style={styles.name} numberOfLines={1}>{v.counterparty.name}</Text>
          <Text style={[styles.amount, { color: amountColor }]}>
            {open ? `${isLender ? '+' : '-'}${formatCents(amount)}` : formatCents(amount)}
          </Text>
        </View>
        <Text style={styles.subtitle} numberOfLines={1}>
          {directionLabel(v)} · {sub}
        </Text>
        <View style={styles.footer}>
          <StatusBadge status={v.status} disputed={v.loan.disputed} small />
          {v.waitingOn === 'you' ? (
            <Text style={[styles.waiting, styles.waitingYou]} numberOfLines={1}>● Your move</Text>
          ) : v.waitingOn === 'them' ? (
            <Text style={styles.waiting} numberOfLines={1}>Waiting on {v.counterparty.name.split(' ')[0]}</Text>
          ) : open && v.amountCents ? (
            <Text style={styles.waiting}>{v.progressPct}% repaid</Text>
          ) : null}
        </View>
      </View>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.radius,
    marginBottom: 10,
    ...theme.shadow.soft,
  },
  pressed: { opacity: 0.85 },
  body: { flex: 1, minWidth: 0 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  name: { flex: 1, fontSize: 16, fontWeight: '800', color: theme.colors.ink },
  amount: { fontSize: 16, fontWeight: '800' },
  subtitle: { fontSize: 13, color: theme.colors.inkSoft, marginTop: 2, marginBottom: 8 },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  waiting: { fontSize: 12, fontWeight: '700', color: theme.colors.inkMuted, flexShrink: 1 },
  waitingYou: { color: theme.colors.primary },
})
