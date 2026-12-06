import { isSupabaseServerConfigured } from "@/lib/supabase/server-config";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function getAuthenticatedSupabase() {
  if (!isSupabaseServerConfigured()) {
    return { configured: false as const, supabase: null, user: null };
  }

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  return { configured: true as const, supabase, user };
}
