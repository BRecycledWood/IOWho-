import { useMemo, useState } from 'react'
import { View, Text, StyleSheet, FlatList, TextInput } from 'react-native'
import { router } from 'expo-router'
import { FileText, Search } from 'lucide-react-native'
import { theme } from '@/lib/theme'
import { useApp } from '@/lib/store'
import { isClosed } from '@/lib/ledger'
import { LoanRow } from '@/components/LoanRow'
import { EmptyState } from '@/components/EmptyState'
import { FAB } from '@/components/FAB'
import { ChipGroup } from '@/components/ui'
import { DemoBar } from '@/components/DemoBar'

type Filter = 'open' | 'lent' | 'borrowed' | 'waiting' | 'closed'

const FILTERS: { value: Filter; label: string }[] = [
  { value: 'open', label: 'Open' },
  { value: 'lent', label: 'You lent' },
  { value: 'borrowed', label: 'You borrowed' },
  { value: 'waiting', label: 'Waiting' },
  { value: 'closed', label: 'Closed' },
]

export default function LoansScreen() {
  const { views } = useApp()
  const [filter, setFilter] = useState<Filter>('open')
  const [query, setQuery] = useState('')

  const list = useMemo(() => {
    const q = query.trim().toLowerCase()
    return views
      .filter((v) => {
        const closed = isClosed(v.status)
        switch (filter) {
          case 'open':
            return !closed
          case 'lent':
            return !closed && v.role === 'lender'
          case 'borrowed':
            return !closed && v.role === 'borrower'
          case 'waiting':
            return v.waitingOn !== null
          case 'closed':
            return closed
        }
      })
      .filter((v) => !q || v.counterparty.name.toLowerCase().includes(q) || (v.loan.description ?? '').toLowerCase().includes(q))
      .sort((a, b) => {
        // Your move first, then most recently changed.
        const rank = (x: typeof a) => (x.waitingOn === 'you' ? 0 : 1)
        return rank(a) - rank(b) || b.loan.updatedAt.localeCompare(a.loan.updatedAt)
      })
  }, [views, filter, query])

  return (
    <View style={styles.container}>
      <DemoBar />
      <FlatList
        data={list}
        keyExtractor={(v) => v.loan.id}
        contentContainerStyle={styles.content}
        ListHeaderComponent={
          <View>
            <View style={styles.search}>
              <Search size={18} color={theme.colors.inkMuted} />
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder="Search people or notes"
                placeholderTextColor={theme.colors.inkMuted}
                style={styles.searchInput}
                accessibilityLabel="Search loans"
              />
            </View>
            <ChipGroup options={FILTERS} value={filter} onChange={setFilter} style={styles.filters} />
          </View>
        }
        renderItem={({ item }) => <LoanRow view={item} onPress={() => router.push(`/loan/${item.loan.id}`)} />}
        ListEmptyComponent={
          <EmptyState
            icon={<FileText size={44} color={theme.colors.inkMuted} />}
            title={query ? 'No matches' : 'Nothing here'}
            subtitle={query ? 'Try a different name.' : filter === 'closed' ? 'Paid, forgiven and withdrawn loans show up here.' : 'Tap New loan to track one.'}
          />
        }
      />
      <View style={styles.fab}>
        <FAB title="New loan" onPress={() => router.push('/loan/new')} />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.colors.background },
  content: { padding: 16, paddingBottom: 110, maxWidth: 720, width: '100%', alignSelf: 'center' },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: theme.colors.surface,
    borderWidth: 1.5,
    borderColor: '#D8D2C4',
    borderRadius: 12,
    paddingHorizontal: 12,
    marginBottom: 12,
  },
  searchInput: { flex: 1, paddingVertical: 12, fontSize: 15, color: theme.colors.ink },
  filters: { marginBottom: 14 },
  fab: { position: 'absolute', right: 16, bottom: 20 },
})
