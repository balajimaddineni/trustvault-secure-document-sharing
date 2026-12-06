import { NextResponse } from "next/server";
import { getAuthenticatedSupabase } from "@/lib/supabase/authenticated";
import { hasSameOrigin, jsonError } from "@/lib/http";

const MAX_FILE_BYTES = 25 * 1024 * 1024;
const ALLOWED_TYPES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "text/plain",
]);

export async function POST(request: Request) {
  if (!hasSameOrigin(request)) {
    return jsonError("Request origin could not be verified.", 403);
  }

  const { configured, supabase, user } = await getAuthenticatedSupabase();
  if (!configured || !supabase) {
    return jsonError("Supabase is not configured for this application.", 503);
  }
  if (!user) {
    return jsonError("Sign in to upload documents.", 401);
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return jsonError("Upload request could not be read.", 400);
  }
  const file = formData.get("file");
  if (!(file instanceof File)) {
    return jsonError("Choose a document to upload.", 400);
  }
  const fileName = file.name.trim();
  if (!fileName) {
    return jsonError("The document must have a file name.", 400);
  }
  if (file.size < 1 || file.size > MAX_FILE_BYTES) {
    return jsonError("Documents must be between 1 byte and 25 MB.", 400);
  }
  if (!ALLOWED_TYPES.has(file.type)) {
    return jsonError("Upload a PDF, PNG, JPEG, or plain-text file.", 415);
  }

  const id = crypto.randomUUID();
  const storagePath = `${user.id}/${id}`;
  const { error: uploadError } = await supabase.storage
    .from("documents")
    .upload(storagePath, file, {
      contentType: file.type,
      upsert: false,
    });

  if (uploadError) {
    console.error("Document upload failed:", uploadError.message);
    return jsonError("The document could not be stored. Check your storage setup.", 502);
  }

  const { error: insertError } = await supabase.from("documents").insert({
    id,
    owner_id: user.id,
    name: fileName.slice(0, 255),
    storage_path: storagePath,
    mime_type: file.type,
    size_bytes: file.size,
  });

  if (insertError) {
    const { error: cleanupError } = await supabase.storage
      .from("documents")
      .remove([storagePath]);

    if (cleanupError) {
      console.error("Could not clean up an incomplete upload:", cleanupError.message);
    }
    console.error("Document metadata insert failed:", insertError.message);
    return jsonError("The document was uploaded but could not be registered.", 500);
  }

  return NextResponse.json({ id }, { status: 201 });
}
