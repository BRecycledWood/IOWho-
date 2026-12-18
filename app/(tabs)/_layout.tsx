import { Pressable } from 'react-native'
import { Tabs, router } from 'expo-router'
import { House, FileText, Users, Activity, Settings } from 'lucide-react-native'
import { theme } from '@/lib/theme'
import { useApp } from '@/lib/store'

export default function TabLayout() {
  const { needs } = useApp()
  return (
    <Tabs
      screenOptions={{
        headerShown: true,
        headerStyle: {
          backgroundColor: theme.colors.background,
          borderBottomWidth: 1,
          borderBottomColor: theme.colors.border,
          elevation: 0,
          shadowOpacity: 0,
        },
        headerTitleStyle: { fontWeight: '800', fontSize: 20, color: theme.colors.ink },
        headerTintColor: theme.colors.ink,
        headerRight: () => (
          <Pressable
            onPress={() => router.push('/settings')}
            style={{ paddingHorizontal: 16 }}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Settings">
            <Settings size={22} color={theme.colors.inkSoft} />
          </Pressable>
        ),
        tabBarStyle: { backgroundColor: theme.colors.surface, borderTopWidth: 1, borderTopColor: theme.colors.border },
        tabBarActiveTintColor: theme.colors.primary,
        tabBarInactiveTintColor: theme.colors.inkMuted,
        tabBarLabelStyle: { fontSize: 12, fontWeight: '700' },
      }}>
      <Tabs.Screen
        name="index"
        options={{
          title: 'Home',
          headerTitle: 'IOWho?',
          tabBarIcon: ({ color, size }) => <House size={size} color={color} />,
          tabBarBadge: needs.length ? needs.length : undefined,
          tabBarBadgeStyle: { backgroundColor: theme.colors.primary, color: theme.colors.white, fontSize: 11 },
        }}
      />
      <Tabs.Screen
        name="loans"
        options={{ title: 'Loans', tabBarIcon: ({ color, size }) => <FileText size={size} color={color} /> }}
      />
      <Tabs.Screen
        name="people"
        options={{ title: 'People', tabBarIcon: ({ color, size }) => <Users size={size} color={color} /> }}
      />
      <Tabs.Screen
        name="activity"
        options={{ title: 'Activity', tabBarIcon: ({ color, size }) => <Activity size={size} color={color} /> }}
      />
    </Tabs>
  )
}
