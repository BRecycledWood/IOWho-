import 'react-native-url-polyfill/auto'
import { Platform } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY

/** True when Supabase keys are set; otherwise the app runs in demo mode. */
export const hasSupabase = Boolean(supabaseUrl && supabaseAnonKey)

// Only connect when keys are configured, so demo mode never throws
// "supabaseUrl is required" at load time. Every caller checks `hasSupabase`.
export const supabase = (hasSupabase
  ? createClient(supabaseUrl!, supabaseAnonKey!, {
      auth: {
        // Native keeps the session in AsyncStorage; web uses localStorage.
        storage: Platform.OS === 'web' ? undefined : AsyncStorage,
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: Platform.OS === 'web',
      },
    })
  : null) as SupabaseClient
