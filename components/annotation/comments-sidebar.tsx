'use client';

import { MessageSquare, ChevronDown, ChevronRight, Check, FileText, ArrowLeft, Paperclip, Video, Smile, Send, Pencil, X, ImageIcon, XCircle, Trash2 } from 'lucide-react';
import { useState, useEffect, useMemo, useRef } from 'react';
import type { AttachmentRecord } from '@/app/actions/storage';
import CommentBody from './comment-body';
import { createReply, getRepliesForComment, updateReply, deleteReply, type CommentReply } from '@/app/actions/replies';
import { canDeleteAttachment as isAttachmentDeletable } from '@/lib/attachment-permissions';
import { isCustomerComment } from '@/lib/comment-permissions';
import { removeOwnCommentConfirm } from '@/lib/comment-retraction';
import { useConfirm } from '@/components/confirm-dialog';
import { ATTACHMENT_ACCEPT, isFileAttachment, isVideoAttachment } from '@/lib/attachment-types';
import CommentEditor from './comment-editor';
import { getCurrentUser } from '@/app/actions/comments';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { uploadCommentAttachments, validateAttachments } from '@/lib/comment-attachments';
import { compressImageIfWanted } from '@/lib/image-compression';
import {
  shouldCompressAttachment,
  readFullQualityPreference,
  type AttachmentUploader,
} from '@/lib/attachment-quality';
import { CompressionInfo } from '@/components/compression-info';
import { IconTooltip } from '@/components/ui/icon-tooltip';

const EMOJI_OPTIONS = [
  '😀', '😂', '😍', '😎', '🤔', '😅', '😢', '😡',
  '👍', '👎', '🙌', '👏', '🙏', '💪', '👀', '✋',
  '❤️', '🔥', '✨', '🎉', '💯', '✅', '❌', '⚠️',
];

interface Pin {
  id: string;
  number: number;
  x: number;
  y: number;
  content: string;
  author: string;
  timestamp: string;
  status: 'active' | 'resolved';
  attachments?: (AttachmentRecord & { signedUrl: string })[];
  replyCount?: number;
  /** 'customer' when written through a share link — locked against edit/delete. */
  authorRole?: string | null;
}

interface ImageData {
  id: string;
  name: string;
  pins: Pin[];
}

interface CommentsSidebarProps {
  allImages: ImageData[];
  currentImageId: string;
  selectedPinId: string | null;
  onSelectPin: (id: string) => void;
  onResolve: (pinId: string) => void;
  onTabChange?: (tab: 'active' | 'resolved') => void;
  readOnly?: boolean;
  /** Show the resolve toggle even in readOnly mode (e.g. share-link guests who
   *  are allowed to confirm a revision is done). */
  canResolve?: boolean;
  onEditComment?: (commentId: string, newText: string) => Promise<{ success: boolean; error?: string }>;
  onDeleteAttachment?: (commentId: string, attachmentId: string) => Promise<void>;
  onDeleteComment?: (commentId: string) => Promise<void>;
  /** Lets the client who wrote a comment or reply take it back. Distinct from
   *  onDeleteComment, which is the team's delete and never touches a
   *  customer's words (migration 024). */
  onRetractComment?: (commentId: string) => Promise<{ success: boolean; error?: string }>;
  currentUser?: string;
  userRole?: string;
  /** Required to enable attachment uploads in replies (authenticated flow). */
  projectId?: string;
  /** Enable the reply composer + attachment controls even when `readOnly`
   *  (e.g. share-link guests who are allowed to comment). */
  allowReply?: boolean;
  /** Override how a reply is created (e.g. share-link guests post via the
   *  token-validated API instead of the authenticated server action). */
  createReplyFn?: (commentId: string, content: string, userName: string) => Promise<{ success: boolean; reply?: CommentReply; error?: string }>;
  /** Override how reply attachments are uploaded (guests route through the
   *  share API; the project is derived server-side, so no projectId needed). */
  uploadAttachmentsFn?: (commentId: string, files: File[]) => Promise<{ failed: string[] }>;
  /** Only allow deleting attachments on comments the current user authored
   *  (used for share-link guests). */
  restrictAttachmentsToOwn?: boolean;
  /** Who is attaching: the share view passes 'customer'. */
  uploaderRole?: AttachmentUploader;
}

const ELEVATED_ROLES = ['admin', 'pm'];

function getInitials(name: string) {
  return name
    .split(' ')
    .map(n => n[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);
}

interface ThreadDetailProps {
  pin: Pin;
  onBack: () => void;
  onResolve: (pinId: string) => void;
  readOnly: boolean;
  canResolve?: boolean;
  onEditComment?: (commentId: string, newText: string) => Promise<{ success: boolean; error?: string }>;
  onDeleteAttachment?: (commentId: string, attachmentId: string) => Promise<void>;
  onDeleteComment?: (commentId: string) => Promise<void>;
  /** Lets the client who wrote a comment or reply take it back. Distinct from
   *  onDeleteComment, which is the team's delete and never touches a
   *  customer's words (migration 024). */
  onRetractComment?: (commentId: string) => Promise<{ success: boolean; error?: string }>;
  currentUser?: string;
  userRole?: string;
  projectId?: string;
  allowReply?: boolean;
  createReplyFn?: (commentId: string, content: string, userName: string) => Promise<{ success: boolean; reply?: CommentReply; error?: string }>;
  uploadAttachmentsFn?: (commentId: string, files: File[]) => Promise<{ failed: string[] }>;
  restrictAttachmentsToOwn?: boolean;
  /** A customer's reply attachments are never re-encoded. */
  uploaderRole?: AttachmentUploader;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function ThreadDetail({ pin, onBack, onResolve, readOnly, canResolve, onEditComment, onDeleteAttachment, onDeleteComment, onRetractComment, currentUser, userRole, projectId, allowReply, createReplyFn, uploadAttachmentsFn, restrictAttachmentsToOwn, uploaderRole = 'team' }: ThreadDetailProps) {
  const [reply, setReply] = useState('');
  const [replies, setReplies] = useState<CommentReply[]>([]);
  // The team's remembered quality choice; read after mount (no localStorage in SSR).
  const [teamFullQuality, setTeamFullQuality] = useState(false);
  useEffect(() => {
    setTeamFullQuality(readFullQualityPreference());
  }, []);
  const compressReplyAttachments = shouldCompressAttachment(uploaderRole, teamFullQuality);
  const [isLoadingReplies, setIsLoadingReplies] = useState(true);
  const [isSendingReply, setIsSendingReply] = useState(false);
  const [currentUserName, setCurrentUserName] = useState(currentUser || 'You');
  const [isEditing, setIsEditing] = useState(false);
  const [editText, setEditText] = useState(pin.content);
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const replyFileInputRef = useRef<HTMLInputElement>(null);
  const [retractingId, setRetractingId] = useState<string | null>(null);
  const confirm = useConfirm();
  const [retractError, setRetractError] = useState<string | null>(null);
  const [pendingReplyFiles, setPendingReplyFiles] = useState<{ id: string; file: File; originalSize: number; compressedSize: number; didCompress: boolean }[]>([]);
  const [replyAttachmentError, setReplyAttachmentError] = useState<string | null>(null);
  const [isDraggingReply, setIsDraggingReply] = useState(false);
  const replyDragDepthRef = useRef(0);
  // Guests are `readOnly` for most controls but may still reply/attach when
  // `allowReply` is set; injected fns route those writes through the share API.
  const interactive = !readOnly || !!allowReply;
  const canAttachToReply = interactive && (!!projectId || !!uploadAttachmentsFn);
  const canDeleteAttachment = interactive && !!onDeleteAttachment;
  const [deletingAttachmentId, setDeletingAttachmentId] = useState<string | null>(null);
  // Reply editing / deletion. Guests (readOnly, reply-only access) don't get
  // these controls: the server actions require a session, so showing them would
  // only produce failures.
  const canManageReplies = !readOnly;

  /** A client taking back their own comment or reply — same confirm dialog as the team's Delete. */
  const retract = async (id: string, kind: 'comment' | 'reply', onGone: () => void) => {
    if (!onRetractComment) return;
    setRetractError(null);
    if (!(await confirm(removeOwnCommentConfirm(kind)))) return;
    setRetractingId(id);
    const res = await onRetractComment(id);
    setRetractingId(null);
    if (!res.success) { setRetractError(res.error || 'Could not remove that.'); return; }
    setRetractError(null);
    onGone();
  };

  const canRetract = (c: { user_name?: string; author?: string; author_role?: string | null; authorRole?: string | null; id: string }) =>
    !!onRetractComment &&
    isCustomerComment(c) &&
    !c.id.startsWith('opt_') &&
    !c.id.startsWith('local_') &&
    (c.user_name ?? c.author ?? '').trim().toLowerCase() ===
      (currentUser ?? currentUserName).trim().toLowerCase();

  const [editingReplyId, setEditingReplyId] = useState<string | null>(null);
  const [editingReplyText, setEditingReplyText] = useState('');
  const [isSavingReply, setIsSavingReply] = useState(false);
  const [replyActionError, setReplyActionError] = useState<string | null>(null);

  const beginEditReply = (item: CommentReply) => {
    setEditingReplyId(item.id);
    setEditingReplyText(item.content);
    setReplyActionError(null);
  };

  const cancelEditReply = () => {
    setEditingReplyId(null);
    setEditingReplyText('');
    setReplyActionError(null);
  };

  const saveEditReply = async () => {
    const trimmed = editingReplyText.trim();
    const id = editingReplyId;
    if (!id || !trimmed || isSavingReply) return;

    const snapshot = replies;
    setIsSavingReply(true);
    setReplyActionError(null);
    // Optimistic: show the new text immediately, roll back if the save fails.
    setReplies(prev => prev.map(r => (r.id === id ? { ...r, content: trimmed } : r)));

    const result = await updateReply(id, trimmed);
    setIsSavingReply(false);

    if (result.success) {
      cancelEditReply();
    } else {
      setReplies(snapshot);
      setReplyActionError(result.error ?? 'Could not save the reply.');
    }
  };

  const removeReply = async (id: string) => {
    if (isSavingReply) return;
    const snapshot = replies;
    setReplyActionError(null);
    // Only this reply goes — the parent comment and sibling replies are untouched.
    setReplies(prev => prev.filter(r => r.id !== id));
    if (editingReplyId === id) cancelEditReply();

    const result = await deleteReply(id);
    if (!result.success) {
      setReplies(snapshot);
      setReplyActionError(result.error ?? 'Could not delete the reply.');
    }
  };

  const handleAttachmentDelete = async (commentId: string, attachmentId: string) => {
    if (!onDeleteAttachment) return;
    setDeletingAttachmentId(attachmentId);
    // Optimistically remove from local reply state if it belonged to a reply
    const snapshot = replies;
    setReplies(prev => prev.map(r => ({
      ...r,
      attachments: r.attachments?.filter(a => a.id !== attachmentId),
    })));
    try {
      await onDeleteAttachment(commentId, attachmentId);
    } catch {
      setReplies(snapshot);
    } finally {
      setDeletingAttachmentId(null);
    }
  };

  useEffect(() => {
    let isCancelled = false;

    const loadThread = async () => {
      setIsLoadingReplies(true);

      const replyData = await getRepliesForComment(pin.id);
      // Only fetch the authenticated user when no `currentUser` was supplied
      // by the parent (e.g. share-link guests already provide their guest name).
      const user = currentUser ? null : await getCurrentUser();

      if (isCancelled) return;

      setReplies(replyData);
      if (currentUser) {
        setCurrentUserName(currentUser);
      } else if (user?.name) {
        setCurrentUserName(user.name);
      }
      setIsLoadingReplies(false);
    };

    loadThread();

    return () => {
      isCancelled = true;
    };
  }, [pin.id, currentUser]);

  // Reset edit UI when the open pin changes
  useEffect(() => {
    setIsEditing(false);
    setEditText(pin.content);
    setEditError(null);
  }, [pin.id, pin.content]);

  const canEdit =
    !!onEditComment &&
    !isCustomerComment(pin) &&
    (
      (userRole && ELEVATED_ROLES.includes(userRole)) ||
      (pin.author?.trim().toLowerCase() === (currentUser ?? currentUserName).trim().toLowerCase())
    );

  const canDelete =
    !readOnly &&
    !!onDeleteComment &&
    !isCustomerComment(pin) &&
    (
      (userRole && ELEVATED_ROLES.includes(userRole)) ||
      (pin.author?.trim().toLowerCase() === (currentUser ?? currentUserName).trim().toLowerCase())
    );

  const handleStartEdit = () => {
    setEditText(pin.content);
    setEditError(null);
    setIsEditing(true);
  };

  const handleCancelEdit = () => {
    setIsEditing(false);
    setEditText(pin.content);
    setEditError(null);
  };

  const handleSaveEdit = async () => {
    if (!onEditComment) return;
    const trimmed = editText.trim();
    if (!trimmed) {
      setEditError('Comment cannot be empty');
      return;
    }
    if (trimmed === pin.content.trim()) {
      setIsEditing(false);
      return;
    }
    setIsSavingEdit(true);
    setEditError(null);
    const result = await onEditComment(pin.id, trimmed);
    setIsSavingEdit(false);
    if (result.success) {
      setIsEditing(false);
    } else {
      setEditError(result.error ?? 'Failed to save changes');
    }
  };

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [replies.length, pin.id]);

  const handleSendReply = async () => {
    const trimmed = reply.trim();
    const pendingSnapshot = pendingReplyFiles;
    const filesToUpload = pendingSnapshot.map(f => f.file);
    if ((!trimmed && filesToUpload.length === 0) || !interactive || isSendingReply) return;

    setIsSendingReply(true);

    const optimisticContent = trimmed || (filesToUpload.length === 1
      ? `📎 ${filesToUpload[0].name}`
      : `📎 ${filesToUpload.length} attachments`);

    const optimistic: CommentReply = {
      id: `opt_${Date.now()}`,
      comment_id: pin.id,
      user_name: currentUserName,
      content: optimisticContent,
      created_at: new Date().toISOString(),
    };

    setReplies(prev => [...prev, optimistic]);
    setReply('');
    setPendingReplyFiles([]);
    setReplyAttachmentError(null);

    const result = await (createReplyFn ?? createReply)(pin.id, optimisticContent, currentUserName);

    if (result.success && result.reply) {
      const newReply = result.reply;
      setReplies(prev => prev.map(r => r.id === optimistic.id ? newReply : r));

      if (filesToUpload.length > 0 && (uploadAttachmentsFn || projectId)) {
        const { failed } = uploadAttachmentsFn
          ? await uploadAttachmentsFn(newReply.id, filesToUpload)
          : await uploadCommentAttachments(newReply.id, projectId!, filesToUpload, true);
        if (failed.length > 0) {
          setReplyAttachmentError(`Failed to upload: ${failed.join(', ')}`);
        }
        // Re-fetch replies so the new attachments (with signed URLs) appear
        const refreshed = await getRepliesForComment(pin.id);
        setReplies(refreshed);
      }
    } else {
      setReplies(prev => prev.filter(r => r.id !== optimistic.id));
      setReply(trimmed);
      setPendingReplyFiles(pendingSnapshot);
    }

    setIsSendingReply(false);
  };

  const addReplyFiles = async (files: File[]) => {
    if (!canAttachToReply) return;
    setReplyAttachmentError(null);
    const { valid, errors } = validateAttachments(files);
    if (errors.length) setReplyAttachmentError(errors.join('; '));
    if (!valid.length) return;
    // Compress images now so the chip can show the savings before sending. A
    // customer's files, and the team's when full quality is on, pass through.
    const pending = await Promise.all(
      valid.map(async file => {
        const { file: out, originalSize, compressedSize, didCompress } =
          await compressImageIfWanted(file, compressReplyAttachments);
        return { id: crypto.randomUUID(), file: out, originalSize, compressedSize, didCompress };
      }),
    );
    setPendingReplyFiles(prev => [...prev, ...pending]);
  };

  const handleReplyFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (replyFileInputRef.current) replyFileInputRef.current.value = '';
    addReplyFiles(files);
  };

  const removePendingReplyFile = (id: string) => {
    setPendingReplyFiles(prev => prev.filter(f => f.id !== id));
  };

  const handleReplyDragEnter = (e: React.DragEvent) => {
    if (!canAttachToReply) return;
    if (!Array.from(e.dataTransfer.types || []).includes('Files')) return;
    e.preventDefault();
    e.stopPropagation();
    replyDragDepthRef.current += 1;
    setIsDraggingReply(true);
  };

  const handleReplyDragOver = (e: React.DragEvent) => {
    if (!canAttachToReply) return;
    if (!Array.from(e.dataTransfer.types || []).includes('Files')) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
  };

  const handleReplyDragLeave = (e: React.DragEvent) => {
    if (!canAttachToReply) return;
    e.preventDefault();
    e.stopPropagation();
    replyDragDepthRef.current = Math.max(0, replyDragDepthRef.current - 1);
    if (replyDragDepthRef.current === 0) setIsDraggingReply(false);
  };

  const handleReplyDrop = (e: React.DragEvent) => {
    if (!canAttachToReply) return;
    e.preventDefault();
    e.stopPropagation();
    replyDragDepthRef.current = 0;
    setIsDraggingReply(false);
    const files = Array.from(e.dataTransfer.files ?? []);
    if (files.length) addReplyFiles(files);
  };

  const isMine = (name: string) =>
    name.trim().toLowerCase() === currentUserName.trim().toLowerCase();

  // The top-level comment's attachments: in guest mode (restrictAttachmentsToOwn)
  // only the author may remove them.
  const canDeletePinAttachment =
    canDeleteAttachment && (!restrictAttachmentsToOwn || isMine(pin.author ?? ''));

  return (
    <div className="flex flex-col h-full">
      {/* Header — same control sizing, pin badge and name/date treatment as
          the comment list, so opening a comment feels like the same surface. */}
      <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-border/50 bg-background">
        <div className="flex items-center gap-2.5 min-w-0">
          <IconTooltip label="Back to comments">
            <button
              onClick={onBack}
              aria-label="Back to comments"
              className="h-8 w-8 shrink-0 flex items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
            >
              <ArrowLeft className="h-4 w-4" strokeWidth={1.75} />
            </button>
          </IconTooltip>

          <span
            className={`shrink-0 w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold ${
              pin.status === 'resolved'
                ? 'bg-green-100 text-green-700'
                : 'bg-primary text-white'
            }`}
          >
            {pin.number}
          </span>

          <div className="min-w-0">
            <p
              className={`text-sm font-semibold truncate ${
                pin.status === 'resolved' ? 'line-through text-gray-500' : 'text-foreground'
              }`}
            >
              {pin.author}
            </p>
            <p className="text-[11px] text-muted-foreground truncate">{pin.timestamp}</p>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {(!readOnly || canResolve) && (
            <IconTooltip label={pin.status === 'resolved' ? 'Mark active' : 'Mark resolved'}>
              <button
                onClick={() => onResolve(pin.id)}
                aria-label={pin.status === 'resolved' ? 'Mark active' : 'Mark resolved'}
                className={`h-8 w-8 flex items-center justify-center rounded-md transition-colors ${
                  pin.status === 'resolved'
                    ? 'text-green-700 bg-green-100 hover:bg-green-200'
                    : 'text-muted-foreground hover:text-foreground hover:bg-muted'
                }`}
              >
                <Check className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </IconTooltip>
          )}
          {canRetract({ ...pin, user_name: pin.author }) && (
            <IconTooltip label="Remove comment">
              <button
                onClick={() => retract(pin.id, 'comment', onBack)}
                disabled={retractingId === pin.id}
                aria-label="Remove comment"
                className="h-8 w-8 flex items-center justify-center rounded-md text-muted-foreground hover:text-red-600 hover:bg-red-50 transition-colors disabled:opacity-50"
              >
                <Trash2 className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </IconTooltip>
          )}
          {canDelete && (
            <IconTooltip label="Delete comment">
              <button
                onClick={() => onDeleteComment?.(pin.id)}
                aria-label="Delete comment"
                className="h-8 w-8 flex items-center justify-center rounded-md text-muted-foreground hover:text-red-600 hover:bg-red-50 transition-colors"
              >
                <Trash2 className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </IconTooltip>
          )}
        </div>
      </div>

      {/* Chat thread */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3 bg-muted/20">
        <div className="flex justify-start">
          <div className="group max-w-[88%] rounded-2xl rounded-tl-md border border-border/60 bg-background px-3 py-2.5 shadow-xs relative">
            <div className="flex items-center gap-2 mb-1.5">
              <div className="size-6 rounded-full bg-muted ring-1 ring-inset ring-border flex items-center justify-center text-foreground font-semibold text-[10px] tracking-tight shrink-0">
                {getInitials(pin.author)}
              </div>
              <span className="text-[11px] font-semibold text-foreground truncate">{pin.author}</span>
              <span className="text-[10px] text-muted-foreground shrink-0">{pin.timestamp}</span>
            </div>

            {isEditing ? (
              <div>
                <CommentEditor
                  value={editText}
                  onChange={setEditText}
                  onSubmit={handleSaveEdit}
                  onCancel={handleCancelEdit}
                  autoFocus
                  disabled={isSavingEdit}
                  minRows={8}
                />
                {editError && (
                  <p className="text-[10px] text-red-500 mt-1">{editError}</p>
                )}
                <div className="flex items-center justify-end gap-1 mt-1.5">
                  <button
                    onClick={handleCancelEdit}
                    disabled={isSavingEdit}
                    className="px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-muted/60 rounded transition-colors disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleSaveEdit}
                    disabled={isSavingEdit || !editText.trim()}
                    className="px-2.5 py-0.5 bg-primary text-primary-foreground rounded text-[11px] font-medium hover:opacity-90 transition-opacity disabled:opacity-50"
                  >
                    {isSavingEdit ? 'Saving…' : 'Save'}
                  </button>
                </div>
              </div>
            ) : (
              <>
                <CommentBody
                  content={pin.content}
                  className="text-[13px] leading-relaxed text-foreground pr-7"
                />
                {retractError && (
                  <p className="mt-1 text-[11px] text-red-600">{retractError}</p>
                )}
                {canEdit && (
                  <IconTooltip label="Edit comment">
                    <button
                      onClick={handleStartEdit}
                      aria-label="Edit comment"
                      className="absolute top-2 right-2 p-1 rounded border border-border/60 bg-background/90 shadow-sm text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                    >
                      <Pencil size={11} />
                    </button>
                  </IconTooltip>
                )}
              </>
            )}

            {pin.attachments && pin.attachments.length > 0 && (
              <div className="mt-2.5 space-y-1.5">
                <div className="flex flex-wrap gap-1.5">
                  {pin.attachments
                    .filter(a => a.mime_type.startsWith('image/'))
                    .map(a => (
                      <div key={a.id} className="relative group">
                        <a href={a.signedUrl} target="_blank" rel="noopener noreferrer">
                          <img
                            src={a.signedUrl}
                            alt={a.original_filename}
                            className={`h-14 w-14 rounded object-cover border border-border/40 ${
                              deletingAttachmentId === a.id ? 'opacity-40' : ''
                            }`}
                          />
                        </a>
                        {canDeletePinAttachment && isAttachmentDeletable(a) && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              handleAttachmentDelete(pin.id, a.id);
                            }}
                            disabled={deletingAttachmentId === a.id}
                            title="Remove attachment"
                            aria-label="Remove attachment"
                            className="absolute -top-1 -right-1 bg-white rounded-full text-gray-500 hover:text-red-600 shadow-sm border border-gray-200 opacity-0 group-hover:opacity-100 transition-opacity disabled:opacity-100"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                </div>

                {pin.attachments
                  .filter(a => isVideoAttachment(a.mime_type))
                  .map(a => (
                    <div key={a.id} className="relative group">
                      <video
                        src={a.signedUrl}
                        controls
                        preload="metadata"
                        className={`w-full max-h-48 rounded border border-border/40 bg-black ${
                          deletingAttachmentId === a.id ? 'opacity-40' : ''
                        }`}
                      />
                      {canDeletePinAttachment && isAttachmentDeletable(a) && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            handleAttachmentDelete(pin.id, a.id);
                          }}
                          disabled={deletingAttachmentId === a.id}
                          title="Remove attachment"
                          aria-label="Remove attachment"
                          className="absolute -top-1 -right-1 bg-white rounded-full text-gray-500 hover:text-red-600 shadow-sm border border-gray-200 opacity-0 group-hover:opacity-100 transition-opacity disabled:opacity-100"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  ))}

                {pin.attachments
                  .filter(a => isFileAttachment(a.mime_type))
                  .map(a => (
                    <div key={a.id} className="group flex items-center gap-1.5 text-xs">
                      <a
                        href={a.signedUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`flex items-center gap-1.5 flex-1 min-w-0 text-muted-foreground hover:text-foreground ${
                          deletingAttachmentId === a.id ? 'opacity-40' : ''
                        }`}
                      >
                        <FileText className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate max-w-45">{a.original_filename}</span>
                      </a>
                      {canDeletePinAttachment && isAttachmentDeletable(a) && (
                        <button
                          type="button"
                          onClick={() => handleAttachmentDelete(pin.id, a.id)}
                          disabled={deletingAttachmentId === a.id}
                          title="Remove attachment"
                          aria-label="Remove attachment"
                          className="shrink-0 text-gray-400 hover:text-red-600 opacity-0 group-hover:opacity-100 transition-opacity disabled:opacity-100"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
              </div>
            )}
          </div>
        </div>

        {isLoadingReplies ? (
          <div className="text-xs text-muted-foreground px-1">Loading replies…</div>
        ) : replies.length === 0 ? (
          <div className="text-xs text-muted-foreground px-1">No replies yet. Start the conversation.</div>
        ) : (
          replies.map(item => {
            const mine = isMine(item.user_name);
            const imageAttachments = item.attachments?.filter(a => a.mime_type.startsWith('image/')) ?? [];
            const pdfAttachments = item.attachments?.filter(a => isFileAttachment(a.mime_type)) ?? [];
            const videoAttachments = item.attachments?.filter(a => isVideoAttachment(a.mime_type)) ?? [];
            return (
              <div key={item.id} className={`group/reply flex ${mine ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-[84%] rounded-2xl px-3 py-2 ${
                    mine
                      ? 'rounded-tr-md bg-primary text-primary-foreground'
                      : 'rounded-tl-md bg-background border border-border/60 text-foreground'
                  } ${item.id.startsWith('opt_') ? 'opacity-70' : ''}`}
                >
                  <div className={`flex items-center justify-between gap-2 mb-1`}>
                    <span className={`text-[12px] ${mine ? 'text-primary-foreground/80' : 'text-muted-foreground'}`}>
                      {mine ? 'You' : item.user_name}
                    </span>
                    {/* Optimistic replies have no server id yet, so they can't be
                        edited or deleted until the create round-trip lands. */}
                    {canRetract(item) && (
                      <button
                        type="button"
                        onClick={() => retract(item.id, 'reply', () => setReplies(prev => prev.filter(r => r.id !== item.id)))}
                        disabled={retractingId === item.id}
                        title="Remove reply"
                        aria-label="Remove reply"
                        className={`p-0.5 rounded transition-colors disabled:opacity-60 ${
                          mine ? 'text-primary-foreground/70 hover:text-primary-foreground' : 'text-muted-foreground hover:text-red-600'
                        }`}
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                    {canManageReplies && mine && !isCustomerComment(item) && !item.id.startsWith('opt_') && editingReplyId !== item.id && (
                      <span className="flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => beginEditReply(item)}
                          title="Edit reply"
                          aria-label="Edit reply"
                          className={`p-0.5 rounded transition-colors ${
                            mine ? 'text-primary-foreground/70 hover:text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          <Pencil className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeReply(item.id)}
                          title="Delete reply"
                          aria-label="Delete reply"
                          className={`p-0.5 rounded transition-colors ${
                            mine ? 'text-primary-foreground/70 hover:text-primary-foreground' : 'text-muted-foreground hover:text-red-600'
                          }`}
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </span>
                    )}
                  </div>
                  {editingReplyId === item.id ? (
                    <div>
                      <CommentEditor
                        value={editingReplyText}
                        onChange={setEditingReplyText}
                        onSubmit={saveEditReply}
                        onCancel={cancelEditReply}
                        autoFocus
                        disabled={isSavingReply}
                        minRows={4}
                      />
                      <div className="flex items-center justify-end gap-1 mt-1.5">
                        <button
                          onClick={cancelEditReply}
                          disabled={isSavingReply}
                          className={`px-2 py-0.5 text-[11px] rounded transition-colors disabled:opacity-50 ${
                            mine ? 'text-primary-foreground/80 hover:bg-white/10' : 'text-muted-foreground hover:bg-muted/60'
                          }`}
                        >
                          Cancel
                        </button>
                        <button
                          onClick={saveEditReply}
                          disabled={isSavingReply || !editingReplyText.trim()}
                          className="px-2.5 py-0.5 bg-white text-primary rounded text-[11px] font-medium hover:opacity-90 transition-opacity disabled:opacity-50"
                        >
                          {isSavingReply ? 'Saving…' : 'Save'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <p className="text-[15px] leading-relaxed wrap-break-word"><CommentBody content={item.content} /></p>
                  )}
                  {(imageAttachments.length > 0 || pdfAttachments.length > 0 || videoAttachments.length > 0) && (
                    <div className="mt-2 space-y-1.5">
                      {imageAttachments.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {imageAttachments.map(a => (
                            <div key={a.id} className="relative group">
                              <a href={a.signedUrl} target="_blank" rel="noopener noreferrer">
                                <img
                                  src={a.signedUrl}
                                  alt={a.original_filename}
                                  className={`h-12 w-12 rounded object-cover border border-border/40 ${
                                    deletingAttachmentId === a.id ? 'opacity-40' : ''
                                  }`}
                                />
                              </a>
                              {canDeleteAttachment && mine && isAttachmentDeletable(a) && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    handleAttachmentDelete(item.id, a.id);
                                  }}
                                  disabled={deletingAttachmentId === a.id}
                                  title="Remove attachment"
                                  aria-label="Remove attachment"
                                  className="absolute -top-1 -right-1 bg-white rounded-full text-gray-500 hover:text-red-600 shadow-sm border border-gray-200 opacity-0 group-hover:opacity-100 transition-opacity disabled:opacity-100"
                                >
                                  <XCircle className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                      {videoAttachments.map(a => (
                        <div key={a.id} className="relative group">
                          <video
                            src={a.signedUrl}
                            controls
                            preload="metadata"
                            className={`w-full max-h-40 rounded border border-border/40 bg-black ${
                              deletingAttachmentId === a.id ? 'opacity-40' : ''
                            }`}
                          />
                          {canDeleteAttachment && isMine(item.user_name) && isAttachmentDeletable(a) && (
                            <button
                              type="button"
                              onClick={() => handleAttachmentDelete(item.id, a.id)}
                              disabled={deletingAttachmentId === a.id}
                              title="Remove attachment"
                              aria-label="Remove attachment"
                              className="absolute -top-1 -right-1 bg-white rounded-full text-gray-500 hover:text-red-600 shadow-sm border border-gray-200 opacity-0 group-hover:opacity-100 transition-opacity disabled:opacity-100"
                            >
                              <XCircle className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      ))}
                      {pdfAttachments.map(a => (
                        <div key={a.id} className="group flex items-center gap-1.5">
                          <a
                            href={a.signedUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={`flex items-center gap-1.5 flex-1 min-w-0 text-[11px] hover:underline ${
                              mine ? 'text-primary-foreground/90' : 'text-muted-foreground hover:text-foreground'
                            } ${deletingAttachmentId === a.id ? 'opacity-40' : ''}`}
                          >
                            <FileText className="h-3 w-3 shrink-0" />
                            <span className="truncate max-w-40">{a.original_filename}</span>
                          </a>
                          {canDeleteAttachment && isMine(item.user_name) && isAttachmentDeletable(a) && (
                            <button
                              type="button"
                              onClick={() => handleAttachmentDelete(item.id, a.id)}
                              disabled={deletingAttachmentId === a.id}
                              title="Remove attachment"
                              aria-label="Remove attachment"
                              className={`shrink-0 opacity-0 group-hover:opacity-100 transition-opacity disabled:opacity-100 ${
                                mine ? 'text-primary-foreground/70 hover:text-primary-foreground' : 'text-gray-400 hover:text-red-600'
                              }`}
                            >
                              <XCircle className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                  <div className={`text-[12px] mt-1.5 ${mine ? 'text-primary-foreground/80' : 'text-muted-foreground'}`}>
                    {new Date(item.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </div>
                </div>
              </div>
            );
          })
        )}
        {replyActionError && (
          <p className="text-[11px] text-red-500 px-1">{replyActionError}</p>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Reply composer */}
      <div className="px-4 pt-3 pb-4 border-t border-border/50 bg-background">
        <div
          className={`relative rounded-xl border bg-background px-2.5 py-2 transition-colors ${
            isDraggingReply && canAttachToReply
              ? 'border-primary ring-2 ring-primary/30'
              : 'border-border'
          }`}
          onDragEnter={handleReplyDragEnter}
          onDragOver={handleReplyDragOver}
          onDragLeave={handleReplyDragLeave}
          onDrop={handleReplyDrop}
        >
          {isDraggingReply && canAttachToReply && (
            <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-xl bg-primary/5 border-2 border-dashed border-primary">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-primary">
                <Paperclip className="size-3" />
                Drop files to attach
              </div>
            </div>
          )}

          {pendingReplyFiles.length > 0 && (
            <div className="space-y-1 mb-2">
              {pendingReplyFiles.map(p => (
                <div
                  key={p.id}
                  className="flex items-center gap-1.5 px-2 py-1 bg-muted/40 border border-border/60 rounded text-[11px]"
                >
                  {p.file.type.startsWith('image/') ? (
                    <ImageIcon className="size-3 text-blue-500 shrink-0" />
                  ) : (
                    <FileText className="size-3 text-muted-foreground shrink-0" />
                  )}
                  <span className="flex-1 truncate text-foreground">{p.file.name}</span>
                  {p.file.type.startsWith('image/')
                    ? <CompressionInfo
                        originalSize={p.originalSize}
                        compressedSize={p.compressedSize}
                        didCompress={p.didCompress}
                        fullQuality={!compressReplyAttachments}
                        className="shrink-0"
                      />
                    : <span className="text-muted-foreground shrink-0">{formatBytes(p.file.size)}</span>
                  }
                  <IconTooltip label="Remove attachment">
                    <button
                      type="button"
                      onClick={() => removePendingReplyFile(p.id)}
                      aria-label="Remove attachment"
                      className="text-muted-foreground hover:text-red-500 shrink-0 transition-colors"
                    >
                      <X className="size-3" />
                    </button>
                  </IconTooltip>
                </div>
              ))}
            </div>
          )}

          {replyAttachmentError && (
            <p className="text-[10px] text-red-500 mb-1.5">{replyAttachmentError}</p>
          )}

          <input
            type="text"
            value={reply}
            onChange={e => setReply(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSendReply();
              }
            }}
            placeholder={!interactive ? 'Read-only thread' : 'Type a reply...'}
            disabled={!interactive || isSendingReply}
            className="w-full bg-transparent text-[15px] text-foreground placeholder:text-muted-foreground/60 focus:outline-none"
            style={{ fontFamily: 'var(--font-body)' }}
          />

          <input
            ref={replyFileInputRef}
            type="file"
            multiple
            accept={ATTACHMENT_ACCEPT}
            className="hidden"
            onChange={handleReplyFileSelect}
          />

          <div className="flex items-center justify-between mt-2">
            <div className="flex items-center gap-1">
              <Popover>
                <PopoverTrigger asChild>
                  <IconTooltip label="Add emoji" side="top">
                    <button
                      type="button"
                      aria-label="Add emoji"
                      disabled={!interactive || isSendingReply}
                      className="size-7 flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted/50 rounded-full transition-colors disabled:opacity-50 disabled:hover:bg-transparent disabled:hover:text-muted-foreground"
                    >
                      <Smile className="size-3.5" strokeWidth={1.5} />
                    </button>
                  </IconTooltip>
                </PopoverTrigger>
                <PopoverContent align="start" sideOffset={6} className="w-auto p-2">
                  <div className="grid grid-cols-8 gap-1">
                    {EMOJI_OPTIONS.map(emoji => (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() => setReply(prev => prev + emoji)}
                        className="size-7 flex items-center justify-center text-base hover:bg-muted rounded transition-colors"
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                </PopoverContent>
              </Popover>
              <IconTooltip
                side="top"
                label={canAttachToReply ? 'Attach file (images, PDF, video, TXT, DOC, DOCX)' : 'Attachments unavailable'}
              >
                <button
                  type="button"
                  aria-label="Attach file"
                  disabled={!canAttachToReply || isSendingReply}
                  onClick={() => replyFileInputRef.current?.click()}
                  className={`size-7 flex items-center justify-center rounded-full transition-colors disabled:opacity-50 disabled:hover:bg-transparent ${
                    pendingReplyFiles.length > 0
                      ? 'bg-primary/10 text-primary'
                      : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
                  } disabled:text-muted-foreground/60`}
                >
                  <Paperclip className="size-3.5" strokeWidth={1.5} />
                </button>
              </IconTooltip>
              <IconTooltip label="Record video (coming soon)" side="top">
                <button
                  type="button"
                  aria-label="Record video"
                  disabled
                  className="size-7 flex items-center justify-center text-muted-foreground/60 rounded-full"
                >
                  <Video className="size-3.5" strokeWidth={1.5} />
                </button>
              </IconTooltip>
            </div>

            <button
              type="button"
              onClick={handleSendReply}
              disabled={!interactive || isSendingReply || (!reply.trim() && pendingReplyFiles.length === 0)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-primary text-primary-foreground text-[10px] font-semibold tracking-[0.12em] uppercase rounded-md hover:opacity-90 disabled:opacity-45 transition-opacity"
            >
              <Send className="size-3.5" />
              {isSendingReply ? 'Sending' : 'Send'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function CommentsSidebar({
  allImages,
  currentImageId,
  selectedPinId,
  onSelectPin,
  onResolve,
  onTabChange,
  readOnly = false,
  canResolve = false,
  onEditComment,
  onDeleteAttachment,
  onDeleteComment,
  onRetractComment,
  currentUser,
  userRole,
  projectId,
  allowReply,
  createReplyFn,
  uploadAttachmentsFn,
  restrictAttachmentsToOwn,
  uploaderRole = 'team',
}: CommentsSidebarProps) {
  const [expandedImages, setExpandedImages] = useState<string[]>([currentImageId]);
  const [activeTab, setActiveTab] = useState<'active' | 'resolved'>('active');
  const [openThreadPin, setOpenThreadPin] = useState<Pin | null>(null);
  const [deletingAttachmentId, setDeletingAttachmentId] = useState<string | null>(null);

  const canDeleteAttachmentInline = (!readOnly || !!allowReply) && !!onDeleteAttachment;
  const isMineInline = (name?: string) =>
    (name ?? '').trim().toLowerCase() === (currentUser ?? '').trim().toLowerCase();

  // Editing straight from the list, without opening the thread first. Same rule
  // the thread view uses: an elevated role, or your own comment.
  const [editingPinId, setEditingPinId] = useState<string | null>(null);
  const [inlineEditText, setInlineEditText] = useState('');
  const [isSavingInlineEdit, setIsSavingInlineEdit] = useState(false);
  const [inlineEditError, setInlineEditError] = useState<string | null>(null);

  const canEditPin = (pin: Pin) =>
    !!onEditComment &&
    !isCustomerComment(pin) &&
    ((userRole && ELEVATED_ROLES.includes(userRole)) || isMineInline(pin.author));

  // Delete / Remove straight from the list too, with the same rules and the
  // same confirm dialogs as the thread view. A pin still saving (local_ id)
  // has nothing on the server to delete yet.
  const confirm = useConfirm();
  const [listActionError, setListActionError] = useState<{ id: string; message: string } | null>(null);
  const [removingPinId, setRemovingPinId] = useState<string | null>(null);

  const canDeletePin = (pin: Pin) =>
    !readOnly &&
    !!onDeleteComment &&
    !pin.id.startsWith('local_') &&
    !isCustomerComment(pin) &&
    ((userRole && ELEVATED_ROLES.includes(userRole)) || isMineInline(pin.author));

  const canRemovePin = (pin: Pin) =>
    !!onRetractComment &&
    !pin.id.startsWith('local_') &&
    isCustomerComment(pin) &&
    !!(currentUser ?? '').trim() &&
    isMineInline(pin.author);

  const removePin = async (pin: Pin) => {
    if (!onRetractComment) return;
    setListActionError(null);
    if (!(await confirm(removeOwnCommentConfirm('comment')))) return;
    setRemovingPinId(pin.id);
    const res = await onRetractComment(pin.id);
    setRemovingPinId(null);
    if (!res.success) setListActionError({ id: pin.id, message: res.error || 'Could not remove that comment.' });
  };

  const beginInlineEdit = (pin: Pin) => {
    setEditingPinId(pin.id);
    setInlineEditText(pin.content);
    setInlineEditError(null);
  };

  const cancelInlineEdit = () => {
    setEditingPinId(null);
    setInlineEditText('');
    setInlineEditError(null);
  };

  const saveInlineEdit = async (pin: Pin) => {
    if (!onEditComment) return;
    const trimmed = inlineEditText.trim();
    if (!trimmed) {
      setInlineEditError('Comment cannot be empty');
      return;
    }
    if (trimmed === pin.content.trim()) {
      cancelInlineEdit();
      return;
    }
    setIsSavingInlineEdit(true);
    setInlineEditError(null);
    const result = await onEditComment(pin.id, trimmed);
    setIsSavingInlineEdit(false);
    if (result.success) cancelInlineEdit();
    else setInlineEditError(result.error ?? 'Failed to save changes');
  };

  const handleInlineAttachmentDelete = async (commentId: string, attachmentId: string) => {
    if (!onDeleteAttachment) return;
    setDeletingAttachmentId(attachmentId);
    try {
      await onDeleteAttachment(commentId, attachmentId);
    } finally {
      setDeletingAttachmentId(null);
    }
  };

  useEffect(() => {
    setExpandedImages(prev =>
      prev.includes(currentImageId) ? prev : [...prev, currentImageId]
    );
  }, [currentImageId]);

  // Close thread if selected pin changes externally
  useEffect(() => {
    if (!selectedPinId) setOpenThreadPin(null);
  }, [selectedPinId]);

  // Keep the open thread's pin object in sync with the latest props
  // so edits to the original comment surface immediately after save.
  useEffect(() => {
    if (!openThreadPin) return;
    const openId = openThreadPin.id;
    for (const img of allImages) {
      const fresh: Pin | undefined = img.pins.find(p => p.id === openId);
      if (fresh && fresh !== openThreadPin) {
        setOpenThreadPin(fresh);
        return;
      }
    }
  }, [allImages, openThreadPin]);

  const { resolvedCount, activeCount } = useMemo(() => {
    const allPins = allImages.flatMap(img => img.pins);
    return {
      resolvedCount: allPins.filter(p => p.status === 'resolved').length,
      activeCount: allPins.filter(p => p.status !== 'resolved').length,
    };
  }, [allImages]);

  const imageGroups = useMemo(() => allImages
    .map(img => {
      const filtered = img.pins.filter(p =>
        activeTab === 'resolved' ? p.status === 'resolved' : p.status !== 'resolved'
      );
      return {
        ...img,
        filteredPins: filtered,
        totalComments: filtered.length,
      };
    })
    .filter(g => g.totalComments > 0), [allImages, activeTab]);

  const toggleExpandImage = (imageId: string) => {
    setExpandedImages(prev =>
      prev.includes(imageId)
        ? prev.filter(id => id !== imageId)
        : [...prev, imageId]
    );
  };

  const handleSelectPin = (pin: Pin) => {
    onSelectPin(pin.id);
    setOpenThreadPin(pin);
  };

  const renderCommentItem = (pin: Pin) => (
    <div
      key={pin.id}
      onClick={() => handleSelectPin(pin)}
      className={`border-t border-border/40 px-4 py-3 ml-2 cursor-pointer transition-colors ${
        pin.status === 'resolved'
          ? 'bg-gray-50 opacity-70'
          : selectedPinId === pin.id
          ? 'bg-blue-50'
          : 'hover:bg-white'
      }`}
    >
      <div className="flex items-start gap-3">
        <span
          className={`shrink-0 w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold ${
            pin.status === 'resolved'
              ? 'bg-green-100 text-green-700'
              : 'bg-primary text-white'
          }`}
        >
          {pin.number}
        </span>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-0.5">
            <span
              className={`text-sm font-semibold ${
                pin.status === 'resolved' ? 'line-through text-gray-500' : 'text-foreground'
              }`}
            >
              {pin.author}
            </span>
          </div>
          <p className="text-xs text-muted-foreground mb-1.5">{pin.timestamp}</p>
          {editingPinId === pin.id ? (
            <div onClick={e => e.stopPropagation()}>
              <CommentEditor
                autoFocus
                value={inlineEditText}
                onChange={text => {
                  setInlineEditText(text);
                  if (inlineEditError) setInlineEditError(null);
                }}
                onSubmit={() => {
                  if (!isSavingInlineEdit) saveInlineEdit(pin);
                }}
                onCancel={cancelInlineEdit}
                minRows={8}
                disabled={isSavingInlineEdit}
              />
              {inlineEditError && (
                <p className="mt-1 text-[11px] text-destructive">{inlineEditError}</p>
              )}
              <div className="mt-1.5 flex items-center gap-1.5">
                <button
                  onClick={() => saveInlineEdit(pin)}
                  disabled={isSavingInlineEdit || !inlineEditText.trim()}
                  className="text-[11px] px-2 py-0.5 rounded flex items-center gap-1 bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50 transition-colors"
                >
                  <Check size={12} />
                  {isSavingInlineEdit ? 'Saving…' : 'Save'}
                </button>
                <button
                  onClick={cancelInlineEdit}
                  disabled={isSavingInlineEdit}
                  className="text-[11px] px-2 py-0.5 rounded flex items-center gap-1 bg-gray-200 text-gray-700 hover:bg-gray-300 disabled:opacity-50 transition-colors"
                >
                  <X size={12} />
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <CommentBody
              content={pin.content}
              className={`text-sm leading-relaxed ${
                pin.status === 'resolved' ? 'line-through text-gray-500' : 'text-foreground'
              }`}
            />
          )}
          {pin.attachments && pin.attachments.length > 0 && (
            <div className="mt-2 space-y-1">
              <div className="flex flex-wrap gap-1">
                {pin.attachments
                  .filter(a => a.mime_type.startsWith('image/'))
                  .slice(0, 4)
                  .map(a => (
                    <div key={a.id} className="relative group/attachment">
                      <a href={a.signedUrl} target="_blank" rel="noopener noreferrer"
                        onClick={e => e.stopPropagation()}>
                        <img src={a.signedUrl} alt={a.original_filename}
                          className={`h-8 w-8 rounded object-cover border border-border/40 ${
                            deletingAttachmentId === a.id ? 'opacity-40' : ''
                          }`} />
                      </a>
                      {canDeleteAttachmentInline && (!restrictAttachmentsToOwn || isMineInline(pin.author)) && isAttachmentDeletable(a) && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            handleInlineAttachmentDelete(pin.id, a.id);
                          }}
                          disabled={deletingAttachmentId === a.id}
                          title="Remove attachment"
                          aria-label="Remove attachment"
                          className="absolute -top-1 -right-1 bg-white rounded-full text-gray-500 hover:text-red-600 shadow-sm border border-gray-200 opacity-0 group-hover/attachment:opacity-100 transition-opacity disabled:opacity-100"
                        >
                          <XCircle className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  ))}
              </div>
              {pin.attachments
                .filter(a => isFileAttachment(a.mime_type))
                .map(a => (
                  <div key={a.id} className="group/attachment flex items-center gap-1 text-xs">
                    <a href={a.signedUrl} target="_blank" rel="noopener noreferrer"
                      onClick={e => e.stopPropagation()}
                      className={`flex items-center gap-1 flex-1 min-w-0 text-muted-foreground hover:text-foreground ${
                        deletingAttachmentId === a.id ? 'opacity-40' : ''
                      }`}>
                      <FileText className="h-3 w-3 shrink-0" />
                      <span className="truncate max-w-40">{a.original_filename}</span>
                    </a>
                    {canDeleteAttachmentInline && (!restrictAttachmentsToOwn || isMineInline(pin.author)) && isAttachmentDeletable(a) && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          handleInlineAttachmentDelete(pin.id, a.id);
                        }}
                        disabled={deletingAttachmentId === a.id}
                        title="Remove attachment"
                        aria-label="Remove attachment"
                        className="shrink-0 text-gray-400 hover:text-red-600 opacity-0 group-hover/attachment:opacity-100 transition-opacity disabled:opacity-100"
                      >
                        <XCircle className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                ))}
            </div>
          )}
          {listActionError?.id === pin.id && (
            <p className="mt-1 text-[11px] text-red-600">{listActionError.message}</p>
          )}
          {(!readOnly || canResolve || canEditPin(pin) || canDeletePin(pin) || canRemovePin(pin)) && editingPinId !== pin.id && (
            <div className="mt-2 flex items-center justify-end gap-1.5">
              {(pin.replyCount ?? 0) > 0 && (
                <span
                  className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded bg-blue-50 text-blue-700"
                  title={`${pin.replyCount} ${pin.replyCount === 1 ? 'reply' : 'replies'}`}
                >
                  <MessageSquare size={12} strokeWidth={1.75} />
                  {pin.replyCount}
                </span>
              )}
              {canEditPin(pin) && (
                <button
                  onClick={e => { e.stopPropagation(); beginInlineEdit(pin); }}
                  title="Edit comment"
                  aria-label="Edit comment"
                  className="text-[11px] px-2 py-0.5 rounded flex items-center gap-1 bg-gray-100 text-gray-600 hover:bg-gray-200 hover:text-foreground transition-colors"
                >
                  <Pencil size={12} />
                </button>
              )}
              {canDeletePin(pin) && (
                <IconTooltip label="Delete comment">
                  <button
                    onClick={e => { e.stopPropagation(); void onDeleteComment?.(pin.id); }}
                    aria-label="Delete comment"
                    className="text-[11px] px-2 py-0.5 rounded flex items-center gap-1 bg-gray-100 text-gray-600 hover:bg-red-50 hover:text-red-600 transition-colors"
                  >
                    <Trash2 size={12} />
                  </button>
                </IconTooltip>
              )}
              {canRemovePin(pin) && (
                <IconTooltip label="Remove comment">
                  <button
                    onClick={e => { e.stopPropagation(); void removePin(pin); }}
                    disabled={removingPinId === pin.id}
                    aria-label="Remove comment"
                    className="text-[11px] px-2 py-0.5 rounded flex items-center gap-1 bg-gray-100 text-gray-600 hover:bg-red-50 hover:text-red-600 transition-colors disabled:opacity-50"
                  >
                    <Trash2 size={12} />
                  </button>
                </IconTooltip>
              )}
              {(!readOnly || canResolve) && (
                <button
                  onClick={e => { e.stopPropagation(); onResolve(pin.id); }}
                  className={`text-[11px] px-2 py-0.5 rounded flex items-center gap-1 transition-colors ${
                    pin.status === 'resolved'
                      ? 'bg-green-100 text-green-700 hover:bg-green-200'
                      : 'bg-gray-200 text-gray-700 hover:bg-gray-300'
                  }`}
                >
                  <Check size={12} />
                  {pin.status === 'resolved' ? 'Resolved' : 'Resolve'}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div data-testid="comments-sidebar" className="w-72 border-r border-border/50 bg-background flex flex-col overflow-hidden relative">
      {/* Main list — slides left when thread opens */}
      <div
        className={`flex flex-col h-full transition-transform duration-300 ease-in-out ${
          openThreadPin ? '-translate-x-full' : 'translate-x-0'
        }`}
      >
        {/* Tabs */}
        <div className="flex items-center gap-6 px-5 py-3 border-b border-border/50">
          <button
            onClick={() => { setActiveTab('active'); onTabChange?.('active'); }}
            className={`text-sm font-semibold pb-1 transition-colors ${
              activeTab === 'active'
                ? 'text-foreground border-b-2 border-primary'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            {activeCount} Active
          </button>
          <button
            onClick={() => { setActiveTab('resolved'); onTabChange?.('resolved'); }}
            className={`text-sm pb-1 transition-colors ${
              activeTab === 'resolved'
                ? 'text-foreground font-semibold border-b-2 border-primary'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            {resolvedCount} Resolved
          </button>
        </div>

        <div className="flex-1 overflow-y-auto">
          {imageGroups.length === 0 ? (
            <div className="p-2 text-center text-muted-foreground">
              <MessageSquare size={22} className="mx-auto mb-2 opacity-50" />
              <p className="text-sm">No comments</p>
            </div>
          ) : (
            <div className="divide-y divide-border/40">
              {imageGroups.map(imageGroup => (
                <div key={imageGroup.id}>
                  <button
                    onClick={() => toggleExpandImage(imageGroup.id)}
                    className="w-full flex items-center gap-2 p-4 hover:bg-gray-50 transition-colors"
                  >
                    {expandedImages.includes(imageGroup.id) ? (
                      <ChevronDown size={16} className="text-gray-600" />
                    ) : (
                      <ChevronRight size={16} className="text-gray-600" />
                    )}
                    <span className="text-sm font-semibold text-gray-900">
                      {imageGroup.name.length > 18
                        ? `${imageGroup.name.slice(0, 18)}...`
                        : imageGroup.name}
                    </span>
                    <span className="ml-auto text-xs text-muted-foreground bg-gray-100 px-2 py-1 rounded">
                      {imageGroup.totalComments}
                    </span>
                  </button>
                  {expandedImages.includes(imageGroup.id) && (
                    <div className="bg-gray-50">
                      {imageGroup.filteredPins.map(renderCommentItem)}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Thread detail — slides in from right */}
      <div
        className={`absolute inset-0 bg-background transition-transform duration-300 ease-in-out z-10 ${
          openThreadPin ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        {openThreadPin && (
          <ThreadDetail
            pin={openThreadPin}
            onBack={() => setOpenThreadPin(null)}
            onResolve={onResolve}
            readOnly={readOnly}
            canResolve={canResolve}
            onEditComment={onEditComment}
            onRetractComment={onRetractComment}
            onDeleteAttachment={onDeleteAttachment}
            onDeleteComment={(id) => {
              const result = onDeleteComment?.(id);
              setOpenThreadPin(null);
              return result ?? Promise.resolve();
            }}
            currentUser={currentUser}
            userRole={userRole}
            uploaderRole={uploaderRole}
            projectId={projectId}
            allowReply={allowReply}
            createReplyFn={createReplyFn}
            uploadAttachmentsFn={uploadAttachmentsFn}
            restrictAttachmentsToOwn={restrictAttachmentsToOwn}
          />
        )}
      </div>
    </div>
  );
}