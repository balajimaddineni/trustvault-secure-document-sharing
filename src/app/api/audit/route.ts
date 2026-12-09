import { NextResponse } from "next/server";
import { hasSameOrigin, jsonError } from "@/lib/http";
import { getAuthenticatedSupabase } from "@/lib/supabase/authenticated";

export async function POST(request: Request) {
  if (!hasSameOrigin(request)) {
    return jsonError("Request origin could not be verified.", 403);
  }

  const { configured, supabase, user } = await getAuthenticatedSupabase();
  if (!configured || !supabase) {
    return jsonError("Supabase is not configured for this application.", 503);
  }
  if (!user) {
    return jsonError("Sign in to record this event.", 401);
  }

  let action: unknown;
  try {
    ({ action } = await request.json());
  } catch {
    return jsonError("Invalid request body.", 400);
  }
  if (action !== "login" && action !== "signup") {
    return jsonError("Unsupported audit event.", 400);
  }

  const { error } = await supabase.rpc("record_auth_event", {
    p_action: action,
  });
  if (error) {
    console.error("Authentication event audit failed:", error.message);
    return jsonError("Could not record the authentication event.", 500);
  }

  return NextResponse.json({ recorded: true }, { status: 201 });
}
