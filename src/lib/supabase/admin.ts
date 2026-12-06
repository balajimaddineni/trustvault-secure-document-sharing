import "server-only";

import { createClient } from "@supabase/supabase-js";
import {
  getSupabaseServiceRoleKey,
  getSupabaseServerUrl,
} from "@/lib/supabase/server-config";
import type { Database } from "@/lib/database.types";

export function createStorageAdminClient() {
  return createClient<Database>(getSupabaseServerUrl(), getSupabaseServiceRoleKey(), {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}
