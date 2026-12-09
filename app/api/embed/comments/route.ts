import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { COMMENT_MAX_LENGTH } from '@/lib/validation/schemas';
import { nanoid } from 'nanoid';
import { markCustomerAuthored } from '@/lib/comment-permissions';
import { supabaseAdmin as supabase } from '@/lib/supabase';
import { checkRateLimit } from '@/lib/rate-limit';
import { allocateProjectCommentNumber } from '@/lib/comment-numbering';
import { normalizeUrl, derivePageName, UnsafeUrlError } from '@/lib/website/url';
import {
  embedCors as cors,
  embedJson as json,
  resolveEmbedProject as resolveProject,
  attachmentsForComments,
} from '@/lib/website/embed-share';
import { retractOwnComment } from '@/lib/comment-retraction';
import { captureCommentShot } from '@/lib/website/snapshot/comment-shot';

/**
 * The endpoint the embed script talks to.
 *
 * This is called from the reviewed site's own domain, so every response
 * carries CORS headers — unlike /api/share/comment, which is only ever called
 * from our own pages.
 *
 * Auth is a share-link token, reused deliberately rather than invented: it
 * already carries permissions (view / comment / draw_and_comment), expiry and
 * revocation, and an agency can hand a client a link or a snippet from the
 * same control without learning two systems.
 *
 *   GET  ?key=<token>&url=<page>   existing comments for that page
 *   POST { key, url, content, … }  leave a comment
 */

export const runtime = 'nodejs';

export async function OPTIONS(request: NextRequest) {
  return new NextResponse(null, { status: 204, headers: cors(request.headers.get('origin')) });
}

/**
 * Finds the thread for a page, creating one the first time somebody comments
 * there. A reviewer should never have to register a page before they can talk
 * about it.
 */
async function threadForPage(projectId: string, pageUrl: string): Promise<string | null> {
  const { data: existing } = await supabase
    .from('markup_threads')
    .select('id')
    .eq('project_id', projectId)
    .eq('source_url', pageUrl)
    .maybeSingle();

  const found = (existing as { id: string } | null)?.id;
  if (found) return found;

  const { data: last } = await supabase
    .from('markup_threads')
    .select('image_index')
    .eq('project_id', projectId)
    .order('image_index', { ascending: false, nullsFirst: false })
    .limit(1)
    .maybeSingle();

  const nextIndex = ((last as { image_index: number | null } | null)?.image_index ?? -1) + 1;

  const { data: created } = await supabase
    .from('markup_threads')
    .insert({
      project_id: projectId,
      thread_name: derivePageName(pageUrl),
      image_index: nextIndex,
      source_url: pageUrl,
      capture_status: 'ready',
      capture_version: 1,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .select('id')
    .single();

  return (created as { id: string } | null)?.id ?? null;
}

// ── GET: existing comments for a page ─────────────────────────────────────
export async function GET(request: NextRequest) {
  const origin = request.headers.get('origin');
  const key = request.nextUrl.searchParams.get('key');
  const rawUrl = request.nextUrl.searchParams.get('url');

  if (!key || !rawUrl) return json({ success: false, error: 'Missing key or url.' }, 400, origin);

  let pageUrl: string;
  try {
    pageUrl = normalizeUrl(rawUrl).toString();
  } catch (err) {
    return json(
      { success: false, error: err instanceof UnsafeUrlError ? err.message : 'Bad url.' },
      400,
      origin
    );
  }

  const resolved = await resolveProject(key);
  if ('error' in resolved) return json({ success: false, error: resolved.error }, 403, origin);

  const { data: thread } = await supabase
    .from('markup_threads')
    .select('id')
    .eq('project_id', resolved.project!.id)
    .eq('source_url', pageUrl)
    .maybeSingle();

  const threadId = (thread as { id: string } | null)?.id;
  if (!threadId) {
    return json({ success: true, canComment: resolved.permissions !== 'view', comments: [] }, 200, origin);
  }

  const { data: rows } = await supabase
    .from('markup_comments')
    .select('id, content, user_name, created_at, status, display_number, pin_number, x_position, y_position, anchor')
    .eq('thread_id', threadId)
    .neq('status', 'deleted')
    .is('parent_comment_id', null)
    .order('created_at', { ascending: true });

  const visible = ((rows ?? []) as any[]).filter((c) => c.type !== 'reply');
  // Files the team attached in the workspace are part of the answer, so the
  // reviewer has to be able to open them from the page they are reviewing.
  const files = await attachmentsForComments(visible.map((c) => c.id));

  const comments = visible.map((c) => ({
    id: c.id,
    number: c.display_number ?? c.pin_number ?? 0,
    content: c.content,
    author: c.user_name,
    createdAt: c.created_at,
    resolved: c.status === 'resolved',
    x: c.x_position,
    y: c.y_position,
    anchor: c.anchor ?? null,
    attachments: files[c.id] ?? [],
  }));

  return json(
    { success: true, canComment: resolved.permissions !== 'view', comments },
    200,
    origin
  );
}

// ── POST: leave a comment ─────────────────────────────────────────────────
const AnchorSchema = z.object({
  // Stamped by the capture serializer; exact within a snapshot version and the
  // reason a snapshot anchor is stronger than a bare CSS path.
  rv: z.coerce.number().int().optional(),
  selector: z.string().max(2000).optional(),
  xPct: z.coerce.number().optional(),
  yPct: z.coerce.number().optional(),
  elementText: z.string().max(300).optional(),
  viewportWidth: z.coerce.number().optional(),
  snapshotVersion: z.coerce.number().int().optional(),
});

/** Where the anchored element sits in the snapshot, for cropping the record. */
const RectSchema = z.object({
  x: z.coerce.number(),
  y: z.coerce.number(),
  width: z.coerce.number(),
  height: z.coerce.number(),
  docWidth: z.coerce.number(),
});

const BodySchema = z.object({
  key: z.string().min(1),
  url: z.string().min(1).max(2000),
  content: z.string().trim().min(1).max(COMMENT_MAX_LENGTH),
  userName: z.string().trim().min(1).max(150),
  // Document-percentage fallback, so the comment still renders if the anchor
  // element is later removed.
  xPosition: z.coerce.number().optional().default(50),
  yPosition: z.coerce.number().optional().default(50),
  anchor: AnchorSchema.optional(),
  // Present when the comment was made on a captured snapshot rather than the
  // live proxy; drives the immutable screenshot.
  snapshotId: z.string().uuid().optional(),
  rect: RectSchema.optional(),
});

const clamp = (v: number) => (Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : 50);

export async function POST(request: NextRequest) {
  const origin = request.headers.get('origin');

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  if (!checkRateLimit(`embed-comment:${ip}`, 60_000, 15)) {
    return json({ success: false, error: 'Too many comments too quickly. Try again shortly.' }, 429, origin);
  }

  let parsed;
  try {
    parsed = BodySchema.parse(await request.json());
  } catch (err) {
    const message = err instanceof z.ZodError ? err.issues[0]?.message ?? 'Invalid input.' : 'Invalid input.';
    return json({ success: false, error: message }, 400, origin);
  }

  let pageUrl: string;
  try {
    pageUrl = normalizeUrl(parsed.url).toString();
  } catch (err) {
    return json(
      { success: false, error: err instanceof UnsafeUrlError ? err.message : 'Bad url.' },
      400,
      origin
    );
  }

  const resolved = await resolveProject(parsed.key);
  if ('error' in resolved) return json({ success: false, error: resolved.error }, 403, origin);
  if (resolved.permissions === 'view') {
    return json({ success: false, error: 'This link is read-only.' }, 403, origin);
  }

  const threadId = await threadForPage(resolved.project!.id, pageUrl);
  if (!threadId) return json({ success: false, error: 'Could not open a thread for this page.' }, 500, origin);

  // Numbers are quoted between agency and client, so they must come from the
  // same project-wide counter the workspace uses — never a per-page count.
  const number = await allocateProjectCommentNumber(supabase as any, resolved.project!.id);

  const { data, error } = await supabase
    .from('markup_comments')
    .insert({
      id: nanoid(),
      thread_id: threadId,
      user_name: parsed.userName,
      content: parsed.content,
      pin_number: number,
      comment_index: number,
      display_number: number,
      x_position: clamp(parsed.xPosition),
      y_position: clamp(parsed.yPosition),
      status: 'active',
      type: 'comment',
      parent_comment_id: null,
      anchor: parsed.anchor ? { ...parsed.anchor, pageUrl } : null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    } as any)
    .select('id, display_number, content, user_name, created_at, status, x_position, y_position, anchor')
    .single();

  if (error) {
    console.error('[embed] could not save comment:', error);
    return json({ success: false, error: 'Could not save that comment.' }, 500, origin);
  }

  const saved = data as any;
  await markCustomerAuthored(supabase, 'markup_comments', saved.id);

  // The immutable record. Cropped from the snapshot's own full-page image, so
  // it is by definition what the commenter was looking at. Best-effort: a
  // comment must never be lost because its screenshot could not be made.
  let screenshotPath: string | null = null;
  if (parsed.snapshotId && parsed.rect) {
    const { data: snapRow } = await supabase
      .from('website_snapshots')
      .select('screenshot_path, doc_width')
      .eq('id', parsed.snapshotId)
      .maybeSingle();
    const snap = snapRow as { screenshot_path: string | null; doc_width: number | null } | null;

    if (snap?.screenshot_path) {
      const shot = await captureCommentShot(
        saved.id,
        snap.screenshot_path,
        parsed.rect,
        parsed.rect.docWidth || snap.doc_width || 1440
      );
      screenshotPath = shot?.path ?? null;
    }

    await supabase
      .from('markup_comments')
      .update({
        snapshot_id: parsed.snapshotId,
        comment_screenshot_path: screenshotPath,
        anchor_confidence: 1,
      })
      .eq('id', saved.id);
  }

  return json(
    {
      success: true,
      comment: {
        id: saved.id,
        snapshotId: parsed.snapshotId ?? null,
        screenshotPath,
        number: saved.display_number,
        content: saved.content,
        author: saved.user_name,
        createdAt: saved.created_at,
        resolved: false,
        x: saved.x_position,
        y: saved.y_position,
        anchor: saved.anchor,
        attachments: [],
      },
    },
    200,
    origin
  );
}

// ── DELETE: a reviewer takes back their own comment ───────────────────────
const DeleteSchema = z.object({
  key: z.string().min(1),
  commentId: z.string().min(1),
  userName: z.string().trim().min(1).max(150),
});

export async function DELETE(request: NextRequest) {
  const origin = request.headers.get('origin');

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  if (!checkRateLimit(`embed-retract:${ip}`, 60_000, 20)) {
    return json({ success: false, error: 'Too many requests. Try again shortly.' }, 429, origin);
  }

  let parsed;
  try {
    parsed = DeleteSchema.parse(await request.json());
  } catch {
    return json({ success: false, error: 'Invalid input.' }, 400, origin);
  }

  const resolved = await resolveProject(parsed.key);
  if ('error' in resolved) return json({ success: false, error: resolved.error }, 403, origin);
  if (resolved.permissions === 'view') {
    return json({ success: false, error: 'This link is read-only.' }, 403, origin);
  }

  const result = await retractOwnComment({
    supabase,
    table: 'markup_comments',
    commentId: parsed.commentId,
    userName: parsed.userName,
    // The comment must belong to a page of this review, not merely exist.
    verifyAccess: async row => {
      const { data } = await supabase
        .from('markup_threads')
        .select('project_id')
        .eq('id', row.thread_id)
        .maybeSingle();
      return (data as { project_id: string } | null)?.project_id === resolved.project.id;
    },
  });

  if (!result.ok) return json({ success: false, error: result.error }, result.status, origin);
  return json({ success: true, commentId: parsed.commentId }, 200, origin);
}
