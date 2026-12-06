import { NextResponse } from "next/server";
import { hasSameOrigin, jsonError } from "@/lib/http";
import { getAuthenticatedSupabase } from "@/lib/supabase/authenticated";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ shareId: string }> },
) {
  if (!hasSameOrigin(request)) {
    return jsonError("Request origin could not be verified.", 403);
  }

  const { configured, supabase, user } = await getAuthenticatedSupabase();
  if (!configured || !supabase) {
    return jsonError("Supabase is not configured for this application.", 503);
  }
  if (!user) {
    return jsonError("Sign in to revoke access.", 401);
  }

  const { shareId } = await params;
  if (!UUID_PATTERN.test(shareId)) {
    return jsonError("Choose a valid access grant.", 400);
  }

  const { error } = await supabase.rpc("revoke_document_share", {
    p_share_id: shareId,
  });

  if (error) {
    if (error.code === "42501") {
      return jsonError("Only the document owner can revoke access.", 403);
    }
    console.error("Share revocation failed:", error.message);
    return jsonError("Could not revoke document access.", 500);
  }

  return NextResponse.json({ revoked: true });
}
