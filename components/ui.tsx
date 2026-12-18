// Small shared UI pieces: bottom sheet, chips, date field, banners, toast.
import { useEffect, useRef, type ReactNode } from 'react'
import {
  Animated,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from 'react-native'
import { X } from 'lucide-react-native'
import { theme } from '@/lib/theme'
import { Input } from '@/components/Input'
import { addDays, shortDate, todayISO } from '@/lib/ledger'

// ---------------------------------------------------------------- Sheet

export function Sheet({
  visible,
  title,
  subtitle,
  onClose,
  children,
}: {
  visible: boolean
  title: string
  subtitle?: string
  onClose: () => void
  children: ReactNode
}) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.sheetRoot}>
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close" />
        <View style={styles.sheet}>
          <View style={styles.sheetHeader}>
            <View style={{ flex: 1 }}>
              <Text style={styles.sheetTitle}>{title}</Text>
              {subtitle ? <Text style={styles.sheetSubtitle}>{subtitle}</Text> : null}
            </View>
            <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close">
              <X size={22} color={theme.colors.inkSoft} />
            </Pressable>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.sheetBody}>
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  )
}

// ---------------------------------------------------------------- Chips

export function ChipGroup<T extends string>({
  options,
  value,
  onChange,
  style,
}: {
  options: { value: T; label: string }[]
  value: T | null | undefined
  onChange: (v: T) => void
  style?: ViewStyle
}) {
  return (
    <View style={[styles.chips, style]}>
      {options.map((o) => {
        const selected = o.value === value
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            style={[styles.chip, selected && styles.chipSelected]}
            accessibilityRole="button"
            accessibilityState={{ selected }}>
            <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{o.label}</Text>
          </Pressable>
        )
      })}
    </View>
  )
}

export function FieldLabel({ children }: { children: ReactNode }) {
  return <Text style={styles.fieldLabel}>{children}</Text>
}

// ---------------------------------------------------------------- Date field

export function DateField({
  label,
  value,
  onChange,
  quick = 'future',
  allowEmpty = false,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  quick?: 'future' | 'past'
  allowEmpty?: boolean
}) {
  const t = todayISO()
  const options =
    quick === 'future'
      ? [
          { value: addDays(t, 7), label: '1 week' },
          { value: addDays(t, 14), label: '2 weeks' },
          { value: addDays(t, 30), label: '1 month' },
          ...(allowEmpty ? [{ value: '', label: 'No due date' }] : []),
        ]
      : [
          { value: t, label: 'Today' },
          { value: addDays(t, -1), label: 'Yesterday' },
          { value: addDays(t, -7), label: 'A week ago' },
        ]
  return (
    <View style={{ marginBottom: 6 }}>
      <Input label={label} value={value} onChangeText={onChange} placeholder="YYYY-MM-DD" autoCapitalize="none" />
      <ChipGroup
        options={options.map((o) => ({ value: o.value || '__none__', label: o.label }))}
        value={value || (allowEmpty ? '__none__' : null)}
        onChange={(v) => onChange(v === '__none__' ? '' : v)}
        style={{ marginTop: -8, marginBottom: 12 }}
      />
      {value ? <Text style={styles.dateHint}>{shortDate(value)}</Text> : null}
    </View>
  )
}

// ---------------------------------------------------------------- Banners

type Tone = 'info' | 'warn' | 'good' | 'bad'
const toneColors: Record<Tone, { bg: string; fg: string; border: string }> = {
  info: { bg: theme.colors.primarySoft, fg: theme.colors.primaryDark, border: '#E1D6EC' },
  warn: { bg: theme.colors.amberSoft, fg: theme.colors.amber, border: '#F3DDB8' },
  good: { bg: theme.colors.successSoft, fg: theme.colors.success, border: '#CFE7D9' },
  bad: { bg: theme.colors.redSoft, fg: theme.colors.red, border: '#F1CFC8' },
}

export function Banner({
  tone = 'info',
  title,
  children,
  actions,
  style,
}: {
  tone?: Tone
  title: string
  children?: ReactNode
  actions?: ReactNode
  style?: ViewStyle
}) {
  const c = toneColors[tone]
  return (
    <View style={[styles.banner, { backgroundColor: c.bg, borderColor: c.border }, style]}>
      <Text style={[styles.bannerTitle, { color: c.fg }]}>{title}</Text>
      {typeof children === 'string' ? <Text style={styles.bannerText}>{children}</Text> : children}
      {actions ? <View style={styles.bannerActions}>{actions}</View> : null}
    </View>
  )
}

export function ErrorText({ children }: { children: string | null | undefined }) {
  if (!children) return null
  return (
    <Text style={styles.error} accessibilityLiveRegion="polite">
      {children}
    </Text>
  )
}

// ---------------------------------------------------------------- Small button

export function SmallButton({
  title,
  onPress,
  variant = 'primary',
  disabled,
}: {
  title: string
  onPress: () => void
  variant?: 'primary' | 'outline' | 'ghost'
  disabled?: boolean
}) {
  return (
    <Pressable
      onPress={disabled ? undefined : onPress}
      disabled={disabled}
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.small,
        variant === 'primary' && { backgroundColor: theme.colors.primary },
        variant === 'outline' && { borderWidth: 1.5, borderColor: theme.colors.primary, backgroundColor: theme.colors.surface },
        variant === 'ghost' && { backgroundColor: 'transparent', paddingHorizontal: 6 },
        (pressed || disabled) && { opacity: 0.6 },
      ]}>
      <Text style={[styles.smallText, { color: variant === 'primary' ? theme.colors.white : theme.colors.primaryDark }]}>{title}</Text>
    </Pressable>
  )
}

// ---------------------------------------------------------------- Toast

export function Toast({ text, id }: { text: string; id: number }) {
  const anim = useRef(new Animated.Value(0)).current
  useEffect(() => {
    anim.setValue(0)
    Animated.timing(anim, { toValue: 1, duration: 180, useNativeDriver: Platform.OS !== 'web' }).start()
  }, [id])
  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.toast, { opacity: anim, transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [-12, 0] }) }] }]}>
      <Text style={styles.toastText} accessibilityLiveRegion="polite">{text}</Text>
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  sheetRoot: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: theme.colors.overlay },
  sheet: {
    backgroundColor: theme.colors.background,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '90%',
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
  },
  sheetHeader: { flexDirection: 'row', alignItems: 'flex-start', padding: 20, paddingBottom: 8, gap: 12 },
  sheetTitle: { fontSize: 20, fontWeight: '800', color: theme.colors.ink },
  sheetSubtitle: { fontSize: 14, color: theme.colors.inkSoft, marginTop: 4, lineHeight: 20 },
  sheetBody: { padding: 20, paddingTop: 8, paddingBottom: 36 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: '#D8D2C4',
    backgroundColor: theme.colors.surface,
  },
  chipSelected: { backgroundColor: theme.colors.primarySoft, borderColor: theme.colors.primary },
  chipText: { fontSize: 13, fontWeight: '700', color: theme.colors.inkSoft },
  chipTextSelected: { color: theme.colors.primaryDark },
  fieldLabel: { fontSize: 14, fontWeight: '600', color: theme.colors.inkSoft, marginBottom: 8 },
  dateHint: { fontSize: 12, color: theme.colors.inkMuted, marginTop: -6, marginBottom: 10 },
  banner: { borderWidth: 1, borderRadius: 14, padding: 14, marginBottom: 14 },
  bannerTitle: { fontSize: 15, fontWeight: '800', marginBottom: 4 },
  bannerText: { fontSize: 14, color: theme.colors.inkSoft, lineHeight: 20 },
  bannerActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  error: {
    color: theme.colors.red,
    fontSize: 13,
    marginBottom: 12,
    padding: 10,
    backgroundColor: theme.colors.redSoft,
    borderRadius: 10,
  },
  small: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  smallText: { fontSize: 14, fontWeight: '700' },
  toast: {
    position: 'absolute',
    top: Platform.OS === 'web' ? 16 : 56,
    alignSelf: 'center',
    backgroundColor: theme.colors.ink,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 14,
    maxWidth: 420,
    ...theme.shadow.card,
  },
  toastText: { color: theme.colors.white, fontSize: 14, fontWeight: '700', textAlign: 'center' },
})
