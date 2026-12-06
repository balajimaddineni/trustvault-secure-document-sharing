import "server-only";

import { isSupabasePublicConfigured, getSupabasePublicConfig } from "@/lib/supabase/config";

export function isSupabaseServerConfigured(): boolean {
  return isSupabasePublicConfigured() && Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);
}

export function getSupabaseServerUrl(): string {
  const { url } = getSupabasePublicConfig();
  return process.env.SUPABASE_URL || url;
}

export function getSupabaseServiceRoleKey(): string {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) {
    throw new Error("Set SUPABASE_SERVICE_ROLE_KEY on the server.");
  }
  return key;
}
