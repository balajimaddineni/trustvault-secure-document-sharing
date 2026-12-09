import { jsonError } from "@/lib/http";
import { getAuthenticatedSupabase } from "@/lib/supabase/authenticated";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { configured, supabase, user } = await getAuthenticatedSupabase();
  if (!configured || !supabase) {
    return jsonError("Supabase is not configured for this application.", 503);
  }
  if (!user) {
    return jsonError("Sign in to access this document.", 401);
  }

  const { id } = await params;
  if (!UUID_PATTERN.test(id)) {
    return jsonError("Document not found.", 404);
  }

  const { data: document, error } = await supabase
    .from("documents")
    .select("id")
    .eq("id", id)
    .maybeSingle();

  if (error) {
    console.error("Document access verification failed:", error.message);
    return jsonError("Could not verify document access.", 500);
  }
  if (!document) {
    return jsonError("Document not found.", 404);
  }

  return Response.json({ accessible: true }, {
    headers: { "Cache-Control": "private, no-store, max-age=0" },
  });
}
