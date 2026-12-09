/**
 * Shared pieces of the embed API surface.
 *
 * The embed script runs on the reviewed site's own domain, so every endpoint
 * it talks to needs CORS and share-token auth rather than a session. Both
 * `app/api/embed/comments` and `app/api/embed/attachment` need exactly that,
 * and a token check that drifts between two routes is a security bug waiting
 * to happen — so it lives here once.
 */

import { NextResponse } from 'next/server';
import { supabaseAdmin as supabase } from '@/lib/supabase';
import { validateShareToken } from '@/app/actions/share-links';

export interface EmbedProject {
  id: string;
  project_name: string;
  site_url: string | null;
  kind: string | null;
}

export function embedCors(origin: string | null): Record<string, string> {
  return {
    // The token is the credential and travels in the payload; no cookies are
    // involved, so echoing the caller's origin is safe and keeps the browser
    // happy without maintaining an allowlist of client domains.
    'Access-Control-Allow-Origin': origin || '*',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

export function embedJson(body: unknown, status: number, origin: string | null) {
  return NextResponse.json(body, {
    status,
    headers: { ...embedCors(origin), 'Cache-Control': 'no-store' },
  });
}

/** Resolves the share token to a website project the caller may act on. */
export async function resolveEmbedProject(
  token: string,
): Promise<{ error: string } | { project: EmbedProject; permissions: string }> {
  const { success, shareLink } = await validateShareToken(token);
  if (!success || !shareLink) return { error: 'This feedback link is not valid or has expired.' };
  if (shareLink.resourceType !== 'website_project') {
    return { error: 'That key does not belong to a website review.' };
  }

  const { data } = await supabase
    .from('markup_projects')
    .select('id, project_name, site_url, kind')
    .eq('id', shareLink.resourceId)
    .maybeSingle();

  const project = data as EmbedProject | null;
  if (!project || project.kind !== 'website') return { error: 'That review no longer exists.' };

  return { project, permissions: shareLink.permissions };
}

/**
 * Signed URLs for every attachment on the given comments, keyed by comment id.
 *
 * Best-effort by design: a comment must still render if its file cannot be
 * signed, so a failure yields an empty list rather than an error.
 */
export async function attachmentsForComments(
  commentIds: string[],
): Promise<Record<string, { id: string; name: string; mimeType: string; sizeBytes: number; url: string }[]>> {
  const map: Record<string, { id: string; name: string; mimeType: string; sizeBytes: number; url: string }[]> = {};
  if (commentIds.length === 0) return map;

  const { data, error } = await supabase
    .from('comment_attachments')
    .select('id, comment_id, storage_path, original_filename, mime_type, file_size_bytes')
    .in('comment_id', commentIds);

  if (error || !data) return map;

  const bucket = process.env.NEXT_PUBLIC_SUPABASE_BUCKET_NAME || 'screenshots';
  await Promise.all(
    (data as any[]).map(async row => {
      const { data: signed } = await supabase.storage
        .from(bucket)
        .createSignedUrl(row.storage_path, 3600);
      if (!signed?.signedUrl) return;
      (map[row.comment_id] ??= []).push({
        id: row.id,
        name: row.original_filename,
        mimeType: row.mime_type,
        sizeBytes: row.file_size_bytes,
        url: signed.signedUrl,
      });
    }),
  );

  return map;
}
