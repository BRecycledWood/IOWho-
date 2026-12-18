import { View, Text, StyleSheet, ViewStyle } from 'react-native'
import { theme } from '@/lib/theme'
import { statusLabel } from '@/lib/ledger'
import type { LoanStatus } from '@/types/app'

const statusConfig: Record<LoanStatus, { color: string; soft: string }> = {
  pending: { color: theme.colors.primaryDark, soft: theme.colors.primarySoft },
  declined: { color: theme.colors.inkSoft, soft: theme.colors.borderSoft },
  cancelled: { color: theme.colors.inkMuted, soft: theme.colors.borderSoft },
  active: { color: theme.colors.success, soft: theme.colors.successSoft },
  'partially-paid': { color: theme.colors.success, soft: theme.colors.successSoft },
  overdue: { color: theme.colors.red, soft: theme.colors.redSoft },
  'paid-in-full': { color: theme.colors.inkSoft, soft: theme.colors.borderSoft },
  forgiven: { color: theme.colors.inkSoft, soft: theme.colors.borderSoft },
}

interface StatusBadgeProps {
  status: LoanStatus
  disputed?: boolean
  style?: ViewStyle
  small?: boolean
}

export function StatusBadge({ status, disputed, style, small = false }: StatusBadgeProps) {
  const config = disputed ? { color: theme.colors.amber, soft: theme.colors.amberSoft } : statusConfig[status]
  return (
    <View style={[styles.container, { backgroundColor: config.soft }, style]}>
      <Text style={[styles.text, { color: config.color, fontSize: small ? 11 : 12 }]}>
        {disputed ? 'Disputed' : statusLabel(status)}
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 20,
    alignSelf: 'flex-start',
  },
  text: { fontWeight: '700' },
})
