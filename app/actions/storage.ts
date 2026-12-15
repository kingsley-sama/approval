'use server';

import { supabaseAdmin } from '@/lib/supabase';
import { requireUser } from '@/lib/auth/require-user';
import { CUSTOMER_ATTACHMENT_DELETE_ERROR } from '@/lib/attachment-permissions';
import {
  ATTACHMENT_ALLOWED_TYPES,
  maxBytesForAttachment,
  formatMaxSize,
} from '@/lib/attachment-types';
import { SignedUploadUrlSchema, RegisterUploadSchema } from '@/lib/validation/schemas';
import { createThread } from './threads';
import { nanoid } from 'nanoid';

// ─── constants ────────────────────────────────────────────────────────────────

const BUCKET = process.env.NEXT_PUBLIC_SUPABASE_BUCKET_NAME || 'screenshots';



// ─── path helpers ─────────────────────────────────────────────────────────────

/**
 * Render images are scoped to the project they were uploaded to.
 * Duplicated projects copy the thread row (same image_path URL), so duplicates
 * automatically reference the original project's render folder — no file
 * copying needed.
 */
function renderStoragePath(projectId: string, fileName: string): string {
  const timestamp = Date.now();
  const sanitized = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
  return `renders/${projectId}/${timestamp}-${sanitized}`;
}

/**
 * Attachments are scoped to the project they belong to.
 * A UUID prefix guarantees uniqueness even for same-named files.
 */
function attachmentStoragePath(projectId: string, fileName: string): string {
  const uid = nanoid(10);
  const sanitized = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
  return `attachments/${projectId}/${uid}-${sanitized}`;
}

// ─── types ────────────────────────────────────────────────────────────────────

export interface SignedUploadUrlResult {
  success: boolean;
  signedUrl?: string;
  storagePath?: string;
  error?: string;
}

export interface RegisterThreadResult {
  success: boolean;
  publicUrl?: string;
  error?: string;
}

export interface AttachmentUploadUrlResult {
  success: boolean;
  signedUrl?: string;
  storagePath?: string;
  error?: string;
}

export interface RegisterAttachmentResult {
  success: boolean;
  attachmentId?: string;
  error?: string;
}

export interface AttachmentRecord {
  id: string;
  comment_id: string;
  project_id: string;
  storage_path: string;
  original_filename: string;
  mime_type: string;
  file_size_bytes: number;
  created_at: string;
  /**
   * Who uploaded this file. 'customer' means a guest acting through a share
   * link; those attachments are protected from deletion (migration 018).
   * Optional so the type still describes rows read before that migration.
   */
  uploader_role?: 'team' | 'customer';
  uploader_name?: string | null;
}

// ─── render image upload (two-step presigned flow) ────────────────────────────

/**
 * Step 1 — server issues a presigned upload URL for a render image.
 * The file is uploaded directly from the browser to Supabase Storage;
 * no file data passes through Next.js.
 */
export async function getSignedUploadUrl(
  projectId: string,
  fileName: string,
): Promise<SignedUploadUrlResult> {
  try {
    await requireUser();

    const parsed = SignedUploadUrlSchema.safeParse({ fileName });
    if (!parsed.success) {
      return { success: false, error: 'Invalid file name' };
    }

    const storagePath = renderStoragePath(projectId, fileName);

    const { data, error } = await supabaseAdmin.storage
      .from(BUCKET)
      .createSignedUploadUrl(storagePath);

    if (error || !data?.signedUrl) {
      return { success: false, error: error?.message || 'Could not create signed URL' };
    }

    return { success: true, signedUrl: data.signedUrl, storagePath };
  } catch (err: any) {
    return { success: false, error: err.message || 'Failed to generate upload URL' };
  }
}

/**
 * Step 2 — after the client uploads the render, register it as a thread.
 */
export async function registerUploadedFile(
  projectId: string,
  fileName: string,
  storagePath: string,
  imageIndex?: number,
): Promise<RegisterThreadResult> {
  try {
    await requireUser();

    const parsed = RegisterUploadSchema.safeParse({ projectId, fileName, storagePath, imageIndex });
    if (!parsed.success) {
      return { success: false, error: 'Invalid input: ' + parsed.error.issues[0]?.message };
    }

    const publicUrl = supabaseAdmin.storage
      .from(BUCKET)
      .getPublicUrl(storagePath).data.publicUrl;

    const result = await createThread(projectId, {
      path: publicUrl,
      name: fileName,
      filename: storagePath,
    }, imageIndex);

    if (!result.success) {
      return { success: false, error: result.error || 'Thread creation failed' };
    }

    return { success: true, publicUrl };
  } catch (err: any) {
    return { success: false, error: err.message || 'Failed to register file' };
  }
}

// ─── comment attachment upload (two-step presigned flow) ──────────────────────

/**
 * Step 1 — server validates the file metadata and issues a presigned upload URL
 * for a comment attachment.
 */
export async function getAttachmentUploadUrl(
  projectId: string,
  fileName: string,
  mimeType: string,
  fileSizeBytes: number,
): Promise<AttachmentUploadUrlResult> {
  try {
    await requireUser();

    if (!projectId || !fileName) {
      return { success: false, error: 'Missing projectId or fileName' };
    }
    if (!ATTACHMENT_ALLOWED_TYPES.has(mimeType)) {
      return { success: false, error: `File type not allowed: ${mimeType}` };
    }
    if (fileSizeBytes > maxBytesForAttachment(mimeType)) {
      return { success: false, error: `File exceeds the ${formatMaxSize(mimeType)} limit` };
    }

    const storagePath = attachmentStoragePath(projectId, fileName);

    const { data, error } = await supabaseAdmin.storage
      .from(BUCKET)
      .createSignedUploadUrl(storagePath);

    if (error || !data?.signedUrl) {
      return { success: false, error: error?.message || 'Could not create signed URL' };
    }

    return { success: true, signedUrl: data.signedUrl, storagePath };
  } catch (err: any) {
    return { success: false, error: err.message || 'Failed to generate attachment upload URL' };
  }
}

/**
 * Step 2 — after the client uploads the file, register it in comment_attachments.
 */
export async function registerAttachment(
  commentId: string,
  projectId: string,
  storagePath: string,
  originalFilename: string,
  mimeType: string,
  fileSizeBytes: number,
): Promise<RegisterAttachmentResult> {
  try {
    const user = await requireUser();

    if (!commentId || !projectId || !storagePath) {
      return { success: false, error: 'Missing required fields' };
    }

    const { data, error } = await supabaseAdmin
      .from('comment_attachments')
      .insert({
        comment_id: commentId,
        project_id: projectId,
        storage_path: storagePath,
        original_filename: originalFilename,
        mime_type: mimeType,
        file_size_bytes: fileSizeBytes,
        // This path is behind requireUser(), so the uploader is always staff.
        // Guests upload through app/api/share/attachment, which records
        // 'customer' and makes the row undeletable.
        uploader_role: 'team',
        uploader_name: user.name ?? null,
      })
      .select('id')
      .single();

    if (error) {
      return { success: false, error: error.message };
    }

    return { success: true, attachmentId: data.id };
  } catch (err: any) {
    return { success: false, error: err.message || 'Failed to register attachment' };
  }
}

/**
 * Returns a short-lived signed URL for viewing a private attachment.
 * Expires in 1 hour. Never expose raw storage paths to the client.
 */
export async function getAttachmentSignedUrl(
  storagePath: string,
): Promise<{ success: boolean; url?: string; error?: string }> {
  try {
    await requireUser();

    const { data, error } = await supabaseAdmin.storage
      .from(BUCKET)
      .createSignedUrl(storagePath, 60 * 60); // 1 hour

    if (error || !data?.signedUrl) {
      return { success: false, error: error?.message || 'Could not create signed URL' };
    }

    return { success: true, url: data.signedUrl };
  } catch (err: any) {
    return { success: false, error: err.message || 'Failed to create signed URL' };
  }
}

/**
 * Drops attachments whose file is no longer in storage.
 *
 * Signing a missing object fails, which used to leave `signedUrl` as ''. An
 * empty string in an <img src> or <a href> is not harmless: the browser
 * resolves it against the current document and re-requests the *page* as if it
 * were an image, which React warns about explicitly. On a workspace page that
 * means the whole protected route is fetched again, through middleware, once
 * per broken attachment.
 *
 * A row can outlive its file — storage and the table are not transactional —
 * so this has to be handled rather than assumed away. The row is left alone;
 * it simply stops being rendered, and the orphan is logged so it can be
 * reconciled.
 */
function dropUnsignable<T extends { signedUrl: string; storage_path: string; original_filename: string }>(
  rows: T[],
): T[] {
  const usable = rows.filter(a => !!a.signedUrl);
  if (usable.length !== rows.length) {
    for (const a of rows) {
      if (!a.signedUrl) {
        console.warn(
          `[attachments] file missing from storage, hiding it: ${a.original_filename} (${a.storage_path})`,
        );
      }
    }
  }
  return usable;
}

/**
 * Fetches all attachments for a comment, each with a fresh signed URL.
 */
export async function getCommentAttachments(
  commentId: string,
): Promise<{ success: boolean; attachments?: (AttachmentRecord & { signedUrl: string })[]; error?: string }> {
  try {
    await requireUser();

    const { data, error } = await supabaseAdmin
      .from('comment_attachments')
      .select('*')
      .eq('comment_id', commentId)
      .order('created_at', { ascending: true });

    if (error) return { success: false, error: error.message };

    const signed = await Promise.all(
      (data as AttachmentRecord[]).map(async (a) => {
        const { url } = await getAttachmentSignedUrl(a.storage_path);
        return { ...a, signedUrl: url || '' };
      }),
    );
    const attachments = dropUnsignable(signed);

    return { success: true, attachments };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * Batch-fetches attachments for multiple comments in one query.
 * Returns a map of commentId → attachment array (each with a signed URL).
 * Does NOT require an authenticated session — safe to call from the share page.
 */
export async function getAttachmentsForComments(
  commentIds: string[],
): Promise<Record<string, (AttachmentRecord & { signedUrl: string })[]>> {
  if (!commentIds.length) return {};
  try {
    const { data, error } = await supabaseAdmin
      .from('comment_attachments')
      .select('*')
      .in('comment_id', commentIds)
      .order('created_at', { ascending: true });

    if (error || !data) return {};

    const withUrls = await Promise.all(
      (data as AttachmentRecord[]).map(async (row) => {
        const { data: urlData } = await supabaseAdmin.storage
          .from(BUCKET)
          .createSignedUrl(row.storage_path, 3600);
        return { ...row, signedUrl: urlData?.signedUrl ?? '' };
      }),
    );

    const map: Record<string, (AttachmentRecord & { signedUrl: string })[]> = {};
    for (const a of dropUnsignable(withUrls)) {
      (map[a.comment_id] ??= []).push(a);
    }
    return map;
  } catch {
    return {};
  }
}

/**
 * Deletes an attachment from storage and the database.
 */
export async function deleteAttachment(
  attachmentId: string,
): Promise<{ success: boolean; error?: string }> {
  try {
    await requireUser();

    const { data: existing, error: fetchErr } = await supabaseAdmin
      .from('comment_attachments')
      .select('storage_path, uploader_role, original_filename')
      .eq('id', attachmentId)
      .single();

    if (fetchErr || !existing) {
      return { success: false, error: 'Attachment not found' };
    }

    // Customer uploads are part of the revision record and must survive. The
    // database trigger from migration 018 enforces this too; checking here
    // turns what would be a raw Postgres exception into a usable message.
    if ((existing as { uploader_role?: string }).uploader_role === 'customer') {
      return {
        success: false,
        error: CUSTOMER_ATTACHMENT_DELETE_ERROR,
      };
    }

    // Delete from storage
    await supabaseAdmin.storage.from(BUCKET).remove([existing.storage_path]);

    // Delete DB row
    const { error } = await supabaseAdmin
      .from('comment_attachments')
      .delete()
      .eq('id', attachmentId);

    if (error) return { success: false, error: error.message };

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}
