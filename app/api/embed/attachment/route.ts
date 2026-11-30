/**
 * Attachments for comments left through the embed script.
 *
 * Mirrors `app/api/share/attachment` — same two-step presigned upload, same
 * ownership rule — but called from the reviewed site's own domain, so every
 * response carries CORS headers and auth is the embed share token.
 *
 * A reviewer may only attach to a comment they authored, matched on the stored
 * `user_name`, and the project a file is scoped to is always derived
 * server-side from comment → thread → project so the client never dictates the
 * storage location.
 *
 * Deletion is deliberately absent: everything uploaded here is customer-authored
 * and permanent (migration 018), so there is no path that could remove it.
 *
 *   POST { step: 'sign' }     → validate + issue a presigned upload URL
 *   POST { step: 'register' } → record the uploaded file in comment_attachments
 */

import { NextRequest } from 'next/server';
import { z } from 'zod';
import { nanoid } from 'nanoid';
import { supabaseAdmin as supabase } from '@/lib/supabase';
import { checkRateLimit } from '@/lib/rate-limit';
import { embedCors, embedJson, resolveEmbedProject } from '@/lib/website/embed-share';
import {
  ATTACHMENT_ALLOWED_TYPES,
  maxBytesForAttachment,
  formatMaxSize,
} from '@/lib/attachment-types';

export const runtime = 'nodejs';

const BUCKET = process.env.NEXT_PUBLIC_SUPABASE_BUCKET_NAME || 'screenshots';

function attachmentStoragePath(projectId: string, fileName: string): string {
  const uid = nanoid(10);
  const sanitized = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
  return `attachments/${projectId}/${uid}-${sanitized}`;
}

const SignSchema = z.object({
  step: z.literal('sign'),
  key: z.string().min(1),
  commentId: z.string().min(1),
  userName: z.string().trim().min(1).max(150),
  fileName: z.string().min(1).max(255),
  mimeType: z.string().min(1),
  fileSizeBytes: z.coerce.number().nonnegative(),
});

const RegisterSchema = z.object({
  step: z.literal('register'),
  key: z.string().min(1),
  commentId: z.string().min(1),
  userName: z.string().trim().min(1).max(150),
  storagePath: z.string().min(1),
  originalFilename: z.string().min(1).max(255),
  mimeType: z.string().min(1),
  fileSizeBytes: z.coerce.number().nonnegative(),
});

const BodySchema = z.discriminatedUnion('step', [SignSchema, RegisterSchema]);

export async function OPTIONS(request: NextRequest) {
  return new Response(null, { status: 204, headers: embedCors(request.headers.get('origin')) });
}

/**
 * Confirms the comment exists, belongs to a thread of the token's project, and
 * was written by this reviewer.
 */
async function authorizeComment(
  commentId: string,
  userName: string,
  projectId: string,
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const { data: comment } = await supabase
    .from('markup_comments')
    .select('user_name, thread_id')
    .eq('id', commentId)
    .maybeSingle();

  const row = comment as { user_name: string | null; thread_id: string | null } | null;
  if (!row?.thread_id) return { ok: false, status: 404, error: 'Comment not found.' };

  const { data: thread } = await supabase
    .from('markup_threads')
    .select('project_id')
    .eq('id', row.thread_id)
    .maybeSingle();

  const threadProjectId = (thread as { project_id: string } | null)?.project_id;
  if (!threadProjectId || threadProjectId !== projectId) {
    return { ok: false, status: 403, error: 'Access denied to this resource.' };
  }

  const author = (row.user_name ?? '').trim().toLowerCase();
  if (!author || author !== userName.trim().toLowerCase()) {
    return { ok: false, status: 403, error: 'You can only attach files to your own comments.' };
  }

  return { ok: true };
}

export async function POST(request: NextRequest) {
  const origin = request.headers.get('origin');

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  if (!checkRateLimit(`embed-attachment:${ip}`, 60_000, 30)) {
    return embedJson({ success: false, error: 'Too many uploads too quickly. Try again shortly.' }, 429, origin);
  }

  let parsed: z.infer<typeof BodySchema>;
  try {
    parsed = BodySchema.parse(await request.json());
  } catch (err) {
    const message = err instanceof z.ZodError ? err.issues[0]?.message ?? 'Invalid input.' : 'Invalid input.';
    return embedJson({ success: false, error: message }, 400, origin);
  }

  const resolved = await resolveEmbedProject(parsed.key);
  if ('error' in resolved) return embedJson({ success: false, error: resolved.error }, 403, origin);
  if (resolved.permissions === 'view') {
    return embedJson({ success: false, error: 'This link is read-only.' }, 403, origin);
  }

  if (!ATTACHMENT_ALLOWED_TYPES.has(parsed.mimeType)) {
    return embedJson({ success: false, error: `File type not allowed: ${parsed.mimeType}` }, 400, origin);
  }
  if (parsed.fileSizeBytes > maxBytesForAttachment(parsed.mimeType)) {
    return embedJson(
      { success: false, error: `File exceeds the ${formatMaxSize(parsed.mimeType)} limit.` },
      400,
      origin,
    );
  }

  const auth = await authorizeComment(parsed.commentId, parsed.userName, resolved.project.id);
  if (!auth.ok) return embedJson({ success: false, error: auth.error }, auth.status, origin);

  if (parsed.step === 'sign') {
    const storagePath = attachmentStoragePath(resolved.project.id, parsed.fileName);
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUploadUrl(storagePath);

    if (error || !data?.signedUrl) {
      return embedJson(
        { success: false, error: error?.message || 'Could not create an upload URL.' },
        500,
        origin,
      );
    }
    return embedJson({ success: true, signedUrl: data.signedUrl, storagePath }, 200, origin);
  }

  const { data: inserted, error: insertErr } = await supabase
    .from('comment_attachments')
    .insert({
      comment_id: parsed.commentId,
      project_id: resolved.project.id,
      storage_path: parsed.storagePath,
      original_filename: parsed.originalFilename,
      mime_type: parsed.mimeType,
      file_size_bytes: parsed.fileSizeBytes,
      // Anything uploaded through the embed comes from the customer, which is
      // what makes the row undeletable (migration 018).
      uploader_role: 'customer',
      uploader_name: parsed.userName,
    } as any)
    .select('id, original_filename, mime_type, file_size_bytes')
    .single();

  if (insertErr || !inserted) {
    return embedJson(
      { success: false, error: insertErr?.message || 'Could not save that attachment.' },
      500,
      origin,
    );
  }

  const row = inserted as any;
  const { data: urlData } = await supabase.storage
    .from(BUCKET)
    .createSignedUrl(parsed.storagePath, 3600);

  return embedJson(
    {
      success: true,
      attachment: {
        id: row.id,
        name: row.original_filename,
        mimeType: row.mime_type,
        sizeBytes: row.file_size_bytes,
        url: urlData?.signedUrl ?? '',
      },
    },
    200,
    origin,
  );
}
