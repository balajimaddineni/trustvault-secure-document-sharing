import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { getSupabasePublicConfig } from "@/lib/supabase/config";
import { getSupabaseServerUrl } from "@/lib/supabase/server-config";
import type { Database } from "@/lib/database.types";

export async function createServerSupabaseClient() {
  const cookieStore = await cookies();
  const { anonKey } = getSupabasePublicConfig();

  return createServerClient<Database>(getSupabaseServerUrl(), anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll() {
        // Session refresh is handled by proxy.ts, where response cookies can be written.
      },
    },
  });
}
