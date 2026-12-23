'use client';

import { useState, useEffect, useRef } from 'react';
import { X, Paperclip, Link2, Search, FileText, ImageIcon, XCircle, ExternalLink, Send, Smile, Pencil, Check, Trash2 } from 'lucide-react';
import { getProjectsForMention } from '@/app/actions/projects';
import type { AttachmentRecord } from '@/app/actions/storage';
import CommentBody from './comment-body';
import { getRepliesForComment, createReply, type CommentReply } from '@/app/actions/replies';
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover';
import { IconTooltip } from '@/components/ui/icon-tooltip';
import { compressImageIfWanted } from '@/lib/image-compression';
import {
  shouldCompressAttachment,
  readFullQualityPreference,
  writeFullQualityPreference,
  type AttachmentUploader,
} from '@/lib/attachment-quality';
import { CompressionInfo } from '@/components/compression-info';
import { canDeleteAttachment as isAttachmentDeletable } from '@/lib/attachment-permissions';
import { isCustomerComment } from '@/lib/comment-permissions';
import { removeOwnCommentConfirm } from '@/lib/comment-retraction';
import { useConfirm } from '@/components/confirm-dialog';
import { ATTACHMENT_ACCEPT, isFileAttachment, isVideoAttachment } from '@/lib/attachment-types';
import { validateAttachments } from '@/lib/comment-attachments';
import CommentEditor from './comment-editor';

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
  /** 'customer' when written through a share link — locked against edit/delete. */
  authorRole?: string | null;
}

interface ProjectOption {
  id: string;
  name: string;
}

interface PendingAttachment {
  id: string;
  /** Upload-ready file: the compressed JPEG for images, or the original. */
  file: File;
  originalSize: number;
  compressedSize: number;
  didCompress: boolean;
}

interface CommentModalProps {
  position: { x: number; y: number };
  onClose: () => void;
  onSubmit: (text: string, attachments: File[]) => Promise<void>;
  existingPin?: Pin;
  currentUser: string;
  userRole: string;
  isNewPin: boolean;
  isFullscreen?: boolean;
  disableAttachments?: boolean;
  onAddAttachment?: (commentId: string, files: File[]) => Promise<void>;
  onDeleteAttachment?: (commentId: string, attachmentId: string) => Promise<void>;
  onEditComment?: (commentId: string, newText: string) => Promise<{ success: boolean; error?: string }>;
  onResolve?: (commentId: string) => void;
  onDeleteComment?: (commentId: string) => Promise<void>;
  /** Lets the client who wrote a comment take it back (see
   *  lib/comment-retraction.ts). Separate from onDeleteComment on purpose:
   *  that is the team's delete and must never reach a customer comment. */
  onRetractComment?: (commentId: string) => Promise<{ success: boolean; error?: string }>;
  onUndoShape?: () => void;
  canUndoShape?: boolean;
  /** Override how a reply is created (e.g. share-link guests post via the
   *  token-validated API instead of the authenticated server action). */
  createReplyFn?: (commentId: string, content: string, userName: string) => Promise<{ success: boolean; reply?: CommentReply; error?: string }>;
  /** Who is attaching. A customer's files are never re-encoded; the team picks
   *  per browser. Defaults to the team, so only the share view must opt in. */
  uploaderRole?: AttachmentUploader;
}

const ELEVATED_ROLES = ['admin', 'pm'];
const EMOJI_OPTIONS = [
  '😀', '😁', '😂', '😊', '😍', '😎', '🤔', '🙌',
  '👏', '👍', '👎', '🔥', '💯', '🎉', '❤️', '✅',
] as const;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function CommentModal({
  position,
  onClose,
  onSubmit,
  existingPin,
  currentUser,
  userRole,
  isNewPin,
  isFullscreen,
  disableAttachments = false,
  onAddAttachment,
  onDeleteAttachment,
  onEditComment,
  onResolve,
  onDeleteComment,
  onRetractComment,
  onUndoShape,
  canUndoShape = false,
  createReplyFn,
  uploaderRole = 'team',
}: CommentModalProps) {
  const [deletingAttachmentId, setDeletingAttachmentId] = useState<string | null>(null);

  // The team's remembered choice. Read after mount so the server render and the
  // first client render agree; localStorage does not exist during SSR.
  const [fullQuality, setFullQuality] = useState(false);
  useEffect(() => {
    setFullQuality(readFullQualityPreference());
  }, []);

  const toggleFullQuality = () => {
    setFullQuality(prev => {
      const next = !prev;
      writeFullQualityPreference(next);
      return next;
    });
  };

  const compressAttachments = shouldCompressAttachment(uploaderRole, fullQuality);

  const handleDeleteAttachmentClick = async (attachmentId: string) => {
    if (!existingPin || !onDeleteAttachment) return;
    setDeletingAttachmentId(attachmentId);
    try {
      await onDeleteAttachment(existingPin.id, attachmentId);
    } finally {
      setDeletingAttachmentId(null);
    }
  };
  const [comment, setComment] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isUploadingAttachment, setIsUploadingAttachment] = useState(false);
  const [modalStyle, setModalStyle] = useState<React.CSSProperties>({});

  // Edit mode (existing pin only)
  const [isEditing, setIsEditing] = useState(false);
  const [editText, setEditText] = useState('');
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Reply state
  const [replies, setReplies] = useState<CommentReply[]>([]);
  const [replyText, setReplyText] = useState('');
  const [isSendingReply, setIsSendingReply] = useState(false);
  const repliesEndRef = useRef<HTMLDivElement>(null);

  // Link picker state
  const [showLinkPicker, setShowLinkPicker] = useState(false);
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [projectSearch, setProjectSearch] = useState('');
  const [loadingProjects, setLoadingProjects] = useState(false);

  // Attachment state
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const dragDepthRef = useRef(0);

  const modalRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const editFileInputRef = useRef<HTMLInputElement>(null);

  const canLink = ELEVATED_ROLES.includes(userRole);

  // ── load replies when an existing pin is opened ─────────────────────────────
  useEffect(() => {
    if (!existingPin || isNewPin) return;
    getRepliesForComment(existingPin.id).then(setReplies);
  }, [existingPin?.id, isNewPin]);

  // Reset edit state whenever the open pin changes
  useEffect(() => {
    setIsEditing(false);
    setEditText(existingPin?.content ?? '');
    setEditError(null);
  }, [existingPin?.id, existingPin?.content]);

  const canEditExisting =
    !!existingPin &&
    !isCustomerComment(existingPin) &&
    !!onEditComment &&
    (ELEVATED_ROLES.includes(userRole) ||
      (existingPin.author?.trim().toLowerCase() === currentUser.trim().toLowerCase()));

  const canDeleteExisting =
    !!existingPin &&
    !isCustomerComment(existingPin) &&
    !isNewPin &&
    !!onDeleteComment &&
    (ELEVATED_ROLES.includes(userRole) ||
      (existingPin.author?.trim().toLowerCase() === currentUser.trim().toLowerCase()));

  // The mirror image of canDeleteExisting: this is for the client's own words,
  // which the team may not delete.
  // A just-posted comment has no server id until the save lands; hide Remove
  // until then rather than offering a button that can only fail.
  const canRetractExisting =
    !!existingPin &&
    !isNewPin &&
    !!onRetractComment &&
    !existingPin.id.startsWith('local_') &&
    isCustomerComment(existingPin) &&
    existingPin.author?.trim().toLowerCase() === currentUser.trim().toLowerCase();

  const confirm = useConfirm();
  const [isRetracting, setIsRetracting] = useState(false);
  const [retractError, setRetractError] = useState<string | null>(null);

  // Same flow as the team's Delete: one click, then the confirm dialog.
  const handleRetract = async () => {
    if (!existingPin || !onRetractComment) return;
    if (!(await confirm(removeOwnCommentConfirm('comment')))) return;
    setIsRetracting(true);
    setRetractError(null);
    const res = await onRetractComment(existingPin.id);
    setIsRetracting(false);
    if (!res.success) {
      setRetractError(res.error || 'Could not remove that comment.');
      return;
    }
    onClose();
  };

  const handleStartEdit = () => {
    if (!existingPin) return;
    setEditText(existingPin.content);
    setEditError(null);
    setIsEditing(true);
  };

  const handleCancelEdit = () => {
    setIsEditing(false);
    setEditText(existingPin?.content ?? '');
    setEditError(null);
  };

  const handleSaveEdit = async () => {
    if (!existingPin || !onEditComment) return;
    const trimmed = editText.trim();
    if (!trimmed) {
      setEditError('Comment cannot be empty');
      return;
    }
    if (trimmed === existingPin.content.trim()) {
      setIsEditing(false);
      return;
    }
    setIsSavingEdit(true);
    setEditError(null);
    const result = await onEditComment(existingPin.id, trimmed);
    setIsSavingEdit(false);
    if (result.success) {
      setIsEditing(false);
    } else {
      setEditError(result.error ?? 'Failed to save changes');
    }
  };

  // ── scroll replies to bottom when new ones arrive ───────────────────────────
  useEffect(() => {
    repliesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [replies.length]);

  const handleSendReply = async () => {
    if (!replyText.trim() || !existingPin) return;
    setIsSendingReply(true);
    // Optimistic update
    const optimistic: CommentReply = {
      id: `opt_${Date.now()}`,
      comment_id: existingPin.id,
      user_name: currentUser,
      content: replyText.trim(),
      created_at: new Date().toISOString(),
    };
    setReplies(prev => [...prev, optimistic]);
    setReplyText('');
    const result = await (createReplyFn ?? createReply)(existingPin.id, optimistic.content, currentUser);
    if (result.success && result.reply) {
      setReplies(prev => prev.map(r => r.id === optimistic.id ? result.reply! : r));
    } else {
      // Roll back
      setReplies(prev => prev.filter(r => r.id !== optimistic.id));
      setReplyText(optimistic.content);
    }
    setIsSendingReply(false);
  };

  // ── position modal relative to pin ──────────────────────────────────────────
  useEffect(() => {
    const updatePosition = () => {
      if (!modalRef.current) return;
      const imageContainer = (
        document.querySelector('[data-annotation-image-container]') ||
        document.querySelector('[data-pin]')?.closest('.relative')
      ) as HTMLElement | null;
      if (!imageContainer) return;

      const containerRect = imageContainer.getBoundingClientRect();
      const pinPixelX = (position.x / 100) * containerRect.width;
      const pinPixelY = (position.y / 100) * containerRect.height;

      const gap = 8;
      let top = containerRect.top + pinPixelY + gap;
      let left = containerRect.left + pinPixelX;

      // The modal widens while composing/editing, so measure it.
      const modalWidth = modalRef.current.offsetWidth || 280;
      const modalHeight = modalRef.current.offsetHeight || 240;
      const padding = 15;

      if (left - modalWidth / 2 < padding) left = modalWidth / 2 + padding;
      else if (left + modalWidth / 2 > window.innerWidth - padding)
        left = window.innerWidth - modalWidth / 2 - padding;

      if (top + modalHeight > window.innerHeight - padding)
        top = containerRect.top + pinPixelY - modalHeight - gap;

      setModalStyle({
        position: 'fixed',
        left: `${left}px`,
        top: `${top}px`,
        transform: 'translateX(-50%)',
      });
    };

    updatePosition();
    window.addEventListener('scroll', updatePosition);
    window.addEventListener('resize', updatePosition);
    return () => {
      window.removeEventListener('scroll', updatePosition);
      window.removeEventListener('resize', updatePosition);
    };
  }, [position, isFullscreen, attachments.length, isEditing, isNewPin]);

  // ── load projects when link picker opens ────────────────────────────────────
  useEffect(() => {
    if (!showLinkPicker) return;
    setLoadingProjects(true);
    getProjectsForMention()
      .then(setProjects)
      .finally(() => setLoadingProjects(false));
    setTimeout(() => searchRef.current?.focus(), 50);
  }, [showLinkPicker]);

  // ── submit ───────────────────────────────────────────────────────────────────
  const handleSubmit = async () => {
    if (!comment.trim() || !isNewPin) return;
    setIsSubmitting(true);
    try {
      await onSubmit(comment, attachments.map(a => a.file));
      setComment('');
      setAttachments([]);
    } finally {
      setIsSubmitting(false);
    }
  };

  // ── project mention insertion ────────────────────────────────────────────────
  const insertProjectMention = (project: ProjectOption) => {
    const mention = `@[${project.name}](${project.id})`;
    const textarea = textareaRef.current;
    if (textarea) {
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      const prefix = start > 0 && comment[start - 1] !== ' ' ? ' ' : '';
      const newValue = comment.slice(0, start) + prefix + mention + ' ' + comment.slice(end);
      setComment(newValue);
      setTimeout(() => {
        textarea.focus();
        const cursor = start + prefix.length + mention.length + 1;
        textarea.setSelectionRange(cursor, cursor);
      }, 0);
    } else {
      setComment(prev => `${prev}${mention} `);
    }
    setShowLinkPicker(false);
    setProjectSearch('');
  };

  const insertEmoji = (emoji: string) => {
    const textarea = textareaRef.current;
    if (!textarea) {
      setComment(prev => `${prev}${emoji}`);
      setShowEmojiPicker(false);
      return;
    }

    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const newValue = comment.slice(0, start) + emoji + comment.slice(end);
    setComment(newValue);
    setShowEmojiPicker(false);

    requestAnimationFrame(() => {
      textarea.focus();
      const nextCursor = start + emoji.length;
      textarea.setSelectionRange(nextCursor, nextCursor);
    });
  };

  // ── file selection ───────────────────────────────────────────────────────────
  const validateFiles = validateAttachments;

  const addPendingAttachments = async (files: File[]) => {
    setAttachmentError(null);
    const { valid, errors } = validateFiles(files);
    if (errors.length) setAttachmentError(errors.join('; '));
    if (!valid.length) return;
    // Compress images now so the chip can show the savings before sending. A
    // customer's files, and the team's when full quality is on, pass through.
    const pending = await Promise.all(
      valid.map(async file => {
        const { file: out, originalSize, compressedSize, didCompress } =
          await compressImageIfWanted(file, compressAttachments);
        return { id: crypto.randomUUID(), file: out, originalSize, compressedSize, didCompress };
      }),
    );
    setAttachments(prev => [...prev, ...pending]);
  };

  const uploadEditAttachments = async (files: File[]) => {
    if (!onAddAttachment || !existingPin) return;
    setAttachmentError(null);
    const { valid, errors } = validateFiles(files);
    if (errors.length) setAttachmentError(errors.join('; '));
    if (!valid.length) return;

    setIsUploadingAttachment(true);
    try {
      // Settle quality before handing off; the parent uploads with skipCompression.
      const prepared = await Promise.all(
        valid.map(f => compressImageIfWanted(f, compressAttachments).then(r => r.file)),
      );
      await onAddAttachment(existingPin.id, prepared);
    } finally {
      setIsUploadingAttachment(false);
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (fileInputRef.current) fileInputRef.current.value = '';
    addPendingAttachments(files);
  };

  const removeAttachment = (id: string) => {
    setAttachments(prev => prev.filter(a => a.id !== id));
  };

  const handleEditFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (editFileInputRef.current) editFileInputRef.current.value = '';
    if (!files.length) return;
    await uploadEditAttachments(files);
  };

  // ── drag & drop ──────────────────────────────────────────────────────────────
  const dropEnabled =
    (isNewPin && !disableAttachments) ||
    (!!existingPin && !isNewPin && !!onAddAttachment);

  const handleDragEnter = (e: React.DragEvent) => {
    if (!dropEnabled) return;
    if (!Array.from(e.dataTransfer.types || []).includes('Files')) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current += 1;
    setIsDraggingFile(true);
  };

  const handleDragOver = (e: React.DragEvent) => {
    if (!dropEnabled) return;
    if (!Array.from(e.dataTransfer.types || []).includes('Files')) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (!dropEnabled) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setIsDraggingFile(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    if (!dropEnabled) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setIsDraggingFile(false);
    const files = Array.from(e.dataTransfer.files ?? []);
    if (!files.length) return;
    if (isNewPin) {
      addPendingAttachments(files);
    } else if (existingPin && onAddAttachment) {
      void uploadEditAttachments(files);
    }
  };

  const filteredProjects = projects.filter(p =>
    p.name.toLowerCase().includes(projectSearch.toLowerCase())
  );

  const isImage = (file: File) => file.type.startsWith('image/');

  return (
    <div className="z-50 pointer-events-none">
      <div
        ref={modalRef}
        className={`relative bg-white rounded-md shadow-lg p-2 pointer-events-auto border max-w-[calc(100vw-30px)] transition-all duration-200 ease-out ${
          // Wide while writing so longer, formatted text is comfortable to edit.
          isNewPin || isEditing ? 'w-[34rem]' : 'w-80'
        } ${
          isDraggingFile
            ? 'border-blue-500 ring-2 ring-blue-300/60'
            : 'border-border'
        }`}
        style={modalStyle}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        {isDraggingFile && dropEnabled && (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-md bg-blue-50/85 border-2 border-dashed border-blue-400">
            <div className="flex items-center gap-1.5 text-xs font-medium text-blue-700">
              <Paperclip size={13} />
              Drop files to attach
            </div>
          </div>
        )}
        {/* ── Header ── */}
        <div className="flex items-start justify-between gap-2 mb-1.5">
          {existingPin ? (
            <div className="flex items-center gap-2 flex-1">
              <div
                className={`flex items-center justify-center w-5 h-5 rounded-full text-white text-xs font-bold ${
                  existingPin.status === 'resolved' ? 'bg-green-600' : 'bg-blue-600'
                }`}
              >
                {existingPin.number}
              </div>
              <div className="text-xs text-gray-600 flex-1">
                <div className="font-semibold leading-tight">{existingPin.author}</div>
                <div className="text-gray-500">{existingPin.timestamp}</div>
              </div>
            </div>
          ) : (
            <div className="text-xs font-semibold text-gray-700 flex-1">New comment</div>
          )}
          <div className="flex items-center gap-0.5 shrink-0">
            {existingPin && !isNewPin && onResolve && (
              <IconTooltip label={existingPin.status === 'resolved' ? 'Mark active' : 'Mark resolved'}>
                <button
                  onClick={() => onResolve(existingPin.id)}
                  aria-label={existingPin.status === 'resolved' ? 'Mark active' : 'Mark resolved'}
                  className={`flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-medium transition-colors ${
                    existingPin.status === 'resolved'
                      ? 'bg-green-100 text-green-700 hover:bg-green-200'
                      : 'text-gray-600 hover:bg-gray-100'
                  }`}
                >
                  <Check size={12} strokeWidth={2} />
                  <span>{existingPin.status === 'resolved' ? 'Resolved' : 'Resolve'}</span>
                </button>
              </IconTooltip>
            )}
            {canRetractExisting && (
              <IconTooltip label="Remove comment">
                <button
                  onClick={handleRetract}
                  disabled={isRetracting}
                  aria-label="Remove comment"
                  className="p-1 rounded text-gray-500 hover:text-red-600 hover:bg-red-50 transition-colors disabled:opacity-50"
                >
                  <Trash2 size={13} />
                </button>
              </IconTooltip>
            )}
            {canDeleteExisting && (
              <IconTooltip label="Delete comment">
                <button
                  onClick={() => existingPin && onDeleteComment?.(existingPin.id)}
                  aria-label="Delete comment"
                  className="p-1 rounded text-gray-500 hover:text-red-600 hover:bg-red-50 transition-colors"
                >
                  <Trash2 size={13} />
                </button>
              </IconTooltip>
            )}
            <IconTooltip label="Close">
              <button
                onClick={onClose}
                aria-label="Close"
                className="p-0.5 hover:bg-gray-100 rounded text-gray-600 transition-colors"
              >
                <X size={14} />
              </button>
            </IconTooltip>
          </div>
        </div>

        {retractError && (
          <p className="mb-1.5 text-[11px] text-red-600">{retractError}</p>
        )}

        {/* ── Body ── */}
        {existingPin && !isNewPin ? (
          <>
            {isEditing ? (
              <div className="mb-1.5">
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
                  <p className="text-[10px] text-red-500 mt-1 px-1">{editError}</p>
                )}
                <div className="flex items-center justify-end gap-1 mt-1">
                  <button
                    onClick={handleCancelEdit}
                    disabled={isSavingEdit}
                    className="px-2 py-0.5 text-xs text-gray-600 hover:bg-gray-100 rounded transition-colors disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleSaveEdit}
                    disabled={isSavingEdit || !editText.trim()}
                    className="px-2.5 py-0.5 bg-blue-600 text-white rounded text-xs font-medium hover:bg-blue-700 transition-colors disabled:opacity-50"
                  >
                    {isSavingEdit ? 'Saving...' : 'Save'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="group relative text-sm text-gray-700 px-1.5 py-1 pr-7 bg-gray-50 rounded border border-gray-200 mb-1.5 max-h-[50vh] overflow-y-auto">
                <CommentBody content={existingPin.content} />
                {canEditExisting && (
                  <IconTooltip label="Edit comment">
                    <button
                      onClick={handleStartEdit}
                      aria-label="Edit comment"
                      className="absolute top-1 right-1 p-0.5 rounded border border-gray-200 bg-white shadow-sm text-gray-500 hover:text-gray-900 hover:bg-gray-50 transition-colors"
                    >
                      <Pencil size={11} />
                    </button>
                  </IconTooltip>
                )}
              </div>
            )}
            {existingPin.attachments && existingPin.attachments.length > 0 && (
              <div className="mb-1.5 space-y-1">
                <div className="flex flex-wrap gap-1">
                  {existingPin.attachments
                    .filter(a => a.mime_type.startsWith('image/'))
                    .map(a => (
                      <div key={a.id} className="relative group">
                        <a
                          href={a.signedUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="block"
                        >
                          <img
                            src={a.signedUrl}
                            alt={a.original_filename}
                            className={`h-14 w-14 rounded object-cover border border-border/40 group-hover:opacity-80 transition-opacity ${
                              deletingAttachmentId === a.id ? 'opacity-40' : ''
                            }`}
                          />
                          <ExternalLink size={10} className="absolute bottom-1 right-1 text-white drop-shadow opacity-0 group-hover:opacity-100 transition-opacity" />
                        </a>
                        {onDeleteAttachment && isAttachmentDeletable(a) && (
                          <IconTooltip label="Remove attachment">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                handleDeleteAttachmentClick(a.id);
                              }}
                              disabled={deletingAttachmentId === a.id}
                              aria-label="Remove attachment"
                              className="absolute -top-1 -right-1 bg-white rounded-full text-gray-500 hover:text-red-600 shadow-sm border border-gray-200 opacity-0 group-hover:opacity-100 transition-opacity disabled:opacity-100"
                            >
                              <XCircle size={14} />
                            </button>
                          </IconTooltip>
                        )}
                      </div>
                    ))}
                </div>
                {existingPin.attachments
                  .filter(a => isVideoAttachment(a.mime_type))
                  .map(a => (
                    <div key={a.id} className="relative group">
                      <video
                        src={a.signedUrl}
                        controls
                        preload="metadata"
                        className={`w-full max-h-44 rounded border border-border/40 bg-black ${
                          deletingAttachmentId === a.id ? 'opacity-40' : ''
                        }`}
                      />
                      {onDeleteAttachment && isAttachmentDeletable(a) && (
                        <IconTooltip label="Remove attachment">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              handleDeleteAttachmentClick(a.id);
                            }}
                            disabled={deletingAttachmentId === a.id}
                            aria-label="Remove attachment"
                            className="absolute -top-1 -right-1 bg-white rounded-full text-gray-500 hover:text-red-600 shadow-sm border border-gray-200 opacity-0 group-hover:opacity-100 transition-opacity disabled:opacity-100"
                          >
                            <XCircle size={14} />
                          </button>
                        </IconTooltip>
                      )}
                    </div>
                  ))}
                {existingPin.attachments
                  .filter(a => isFileAttachment(a.mime_type))
                  .map(a => (
                    <div key={a.id} className="group flex items-center gap-1.5 px-2 py-1 bg-gray-50 border border-border rounded text-xs">
                      <a
                        href={a.signedUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`flex items-center gap-1.5 flex-1 min-w-0 text-muted-foreground hover:text-foreground transition-colors ${
                          deletingAttachmentId === a.id ? 'opacity-40' : ''
                        }`}
                      >
                        <FileText size={12} className="text-gray-500 shrink-0" />
                        <span className="flex-1 truncate">{a.original_filename}</span>
                        <ExternalLink size={10} className="shrink-0 opacity-50" />
                      </a>
                      {onDeleteAttachment && isAttachmentDeletable(a) && (
                        <IconTooltip label="Remove attachment">
                          <button
                            type="button"
                            onClick={() => handleDeleteAttachmentClick(a.id)}
                            disabled={deletingAttachmentId === a.id}
                            aria-label="Remove attachment"
                            className="shrink-0 text-gray-400 hover:text-red-600 opacity-0 group-hover:opacity-100 transition-opacity disabled:opacity-100"
                          >
                            <XCircle size={12} />
                          </button>
                        </IconTooltip>
                      )}
                    </div>
                  ))}
              </div>
            )}
            {onAddAttachment && (
              <div className="flex items-center gap-1.5 mt-1">
                <input
                  ref={editFileInputRef}
                  type="file"
                  multiple
                  accept={ATTACHMENT_ACCEPT}
                  className="hidden"
                  onChange={handleEditFileSelect}
                />
                <IconTooltip label="Add attachment">
                  <button
                    onClick={() => editFileInputRef.current?.click()}
                    disabled={isUploadingAttachment}
                    aria-label="Add attachment"
                    className="flex items-center gap-1 p-1 rounded text-xs text-muted-foreground hover:bg-gray-100 hover:text-gray-700 disabled:opacity-50 transition-colors"
                  >
                    <Paperclip size={13} />
                    <span>{isUploadingAttachment ? 'Uploading…' : 'Add attachment'}</span>
                  </button>
                </IconTooltip>
                {attachmentError && (
                  <p className="text-[10px] text-red-500 flex-1">{attachmentError}</p>
                )}
              </div>
            )}

            {/* ── Reply thread ── */}
            <div className="mt-2 border-t border-gray-100 pt-2">
              {replies.length > 0 && (
                <div className="max-h-36 overflow-y-auto space-y-2 mb-2 pr-0.5">
                  {replies.map(reply => (
                    <div key={reply.id} className="flex gap-1.5">
                      <div className="shrink-0 w-5 h-5 rounded-full bg-primary/20 flex items-center justify-center text-[9px] font-bold text-primary uppercase">
                        {reply.user_name.charAt(0)}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-baseline gap-1.5">
                          <span className="text-xs font-semibold text-gray-800 truncate">{reply.user_name}</span>
                          <span className="text-[10px] text-gray-400 shrink-0">
                            {new Date(reply.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>
                        <p className={`text-[13px] text-gray-700 leading-relaxed wrap-break-word ${reply.id.startsWith('opt_') ? 'opacity-60' : ''}`}>
                          <CommentBody content={reply.content} />
                        </p>
                      </div>
                    </div>
                  ))}
                  <div ref={repliesEndRef} />
                </div>
              )}

              {/* Reply input */}
              <div className="flex items-center gap-1">
                <input
                  type="text"
                  placeholder="Reply…"
                  value={replyText}
                  onChange={e => setReplyText(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSendReply(); }
                    if (e.key === 'Escape') onClose();
                  }}
                  disabled={isSendingReply}
                  className="flex-1 px-2 py-1 text-[11px] border border-border rounded bg-white focus:outline-none focus:ring-1 focus:ring-blue-500 disabled:opacity-50"
                />
                <IconTooltip label="Send reply">
                  <button
                    onClick={handleSendReply}
                    disabled={!replyText.trim() || isSendingReply}
                    aria-label="Send reply"
                    className="p-1.5 rounded bg-primary text-white hover:bg-primary/90 disabled:opacity-40 transition-colors"
                  >
                    <Send size={11} />
                  </button>
                </IconTooltip>
              </div>
            </div>
          </>
        ) : (
          <div className="mb-1.5">
            <CommentEditor
              textareaRef={textareaRef}
              placeholder="Add comment..."
              value={comment}
              onChange={setComment}
              onSubmit={handleSubmit}
              onCancel={onClose}
              autoFocus
              minRows={6}
            />
          </div>
        )}

        {/* ── Pending attachments ── */}
        {attachments.length > 0 && (
          <div className="mb-1.5 space-y-1">
            {attachments.map(a => (
              <div
                key={a.id}
                className="flex items-center gap-1.5 px-2 py-1 bg-gray-50 border border-border rounded text-xs"
              >
                {isImage(a.file)
                  ? <ImageIcon size={12} className="text-blue-500 shrink-0" />
                  : <FileText size={12} className="text-gray-500 shrink-0" />
                }
                <span className="flex-1 truncate text-gray-700">{a.file.name}</span>
                {isImage(a.file)
                  ? <CompressionInfo
                      originalSize={a.originalSize}
                      compressedSize={a.compressedSize}
                      didCompress={a.didCompress}
                      fullQuality={!compressAttachments}
                      className="shrink-0"
                    />
                  : <span className="text-gray-400 shrink-0">{formatBytes(a.file.size)}</span>
                }
                <IconTooltip label="Remove attachment">
                  <button
                    onClick={() => removeAttachment(a.id)}
                    aria-label="Remove attachment"
                    className="shrink-0 text-gray-400 hover:text-red-500 transition-colors"
                  >
                    <XCircle size={12} />
                  </button>
                </IconTooltip>
              </div>
            ))}
          </div>
        )}

        {/* ── Attachment error ── */}
        {attachmentError && (
          <p className="text-[10px] text-red-500 mb-1.5 px-1">{attachmentError}</p>
        )}

        {/* ── Project link picker ── */}
        {showLinkPicker && canLink && (
          <div className="mb-1.5 border border-border rounded overflow-hidden">
            <div className="flex items-center gap-1 px-2 py-1 border-b border-border bg-gray-50">
              <Search size={11} className="text-gray-400 shrink-0" />
              <input
                ref={searchRef}
                value={projectSearch}
                onChange={e => setProjectSearch(e.target.value)}
                placeholder="Search projects..."
                className="w-full text-xs bg-transparent outline-none text-gray-700 placeholder:text-gray-400"
                onKeyDown={e => e.key === 'Escape' && setShowLinkPicker(false)}
              />
            </div>
            <div className="max-h-28 overflow-y-auto">
              {loadingProjects ? (
                <div className="px-3 py-2 text-xs text-gray-400">Loading…</div>
              ) : filteredProjects.length === 0 ? (
                <div className="px-3 py-2 text-xs text-gray-400">No projects found</div>
              ) : (
                filteredProjects.map(p => (
                  <button
                    key={p.id}
                    onClick={() => insertProjectMention(p)}
                    className="w-full text-left px-3 py-1.5 text-xs text-gray-700 hover:bg-blue-50 hover:text-blue-700 transition-colors truncate"
                  >
                    {p.name}
                  </button>
                ))
              )}
            </div>
          </div>
        )}

        {/* ── Toolbar ── */}
        <div className="flex gap-0.5 items-center justify-between">
          <div className="flex gap-0.5">
            {isNewPin && onUndoShape && (
              <IconTooltip label="Undo last drawing (Ctrl+Z)">
                <button
                  type="button"
                  onClick={onUndoShape}
                  disabled={!canUndoShape}
                  aria-label="Undo last drawing"
                  className={`p-1 rounded transition-colors duration-150 ${
                    canUndoShape
                      ? 'hover:bg-gray-100 text-gray-600'
                      : 'text-gray-300 cursor-not-allowed'
                  }`}
                >
                  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5">
                    <path d="M9 14L4 9l5-5" />
                    <path d="M4 9h7a5 5 0 015 5v2" />
                  </svg>
                </button>
              </IconTooltip>
            )}
            {isNewPin && (
              <Popover
                open={showEmojiPicker}
                onOpenChange={(open) => {
                  setShowEmojiPicker(open);
                  if (open) setShowLinkPicker(false);
                }}
              >
                <PopoverTrigger asChild>
                  <IconTooltip label="Add emoji">
                    <button
                      className={`p-1 rounded transition-colors duration-150 ${
                        showEmojiPicker
                          ? 'bg-blue-100 text-blue-600'
                          : 'hover:bg-gray-100 text-gray-600'
                      }`}
                      aria-label="Add emoji"
                      type="button"
                    >
                      <Smile size={14} />
                    </button>
                  </IconTooltip>
                </PopoverTrigger>
                <PopoverContent align="start" side="top" className="w-52 p-2">
                  <div className="grid grid-cols-8 gap-1">
                    {EMOJI_OPTIONS.map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() => insertEmoji(emoji)}
                        className="h-7 w-7 rounded text-base leading-none hover:bg-gray-100 transition-colors"
                        title={`Insert ${emoji}`}
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                </PopoverContent>
              </Popover>
            )}
            {canLink && (
              <IconTooltip label="Reference a project">
                <button
                  onClick={() => setShowLinkPicker(v => !v)}
                  aria-label="Reference a project"
                  className={`p-1 rounded transition-colors duration-150 ${
                    showLinkPicker
                      ? 'bg-blue-100 text-blue-600'
                      : 'hover:bg-gray-100 text-gray-600'
                  }`}
                >
                  <Link2 size={14} />
                </button>
              </IconTooltip>
            )}
            {isNewPin && !disableAttachments && (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept={ATTACHMENT_ACCEPT}
                  className="hidden"
                  onChange={handleFileSelect}
                />
                <IconTooltip label="Attach file (images, PDF, video, TXT, DOC, DOCX)">
                  <button
                    onClick={() => fileInputRef.current?.click()}
                    aria-label="Attach file"
                    className={`p-1 rounded transition-colors duration-150 ${
                      attachments.length > 0
                        ? 'bg-blue-100 text-blue-600'
                        : 'hover:bg-gray-100 text-gray-600'
                    }`}
                  >
                    <Paperclip size={14} />
                    {attachments.length > 0 && (
                      <span className="sr-only">{attachments.length} attached</span>
                    )}
                  </button>
                </IconTooltip>
                {uploaderRole === 'team' && (
                  <IconTooltip
                    label={
                      fullQuality
                        ? 'Full quality on — attachments upload as the original file'
                        : 'Full quality off — images are compressed to save space'
                    }
                  >
                    <button
                      onClick={toggleFullQuality}
                      aria-pressed={fullQuality}
                      aria-label="Upload attachments at full quality"
                      className={`px-1.5 py-0.5 rounded text-[10px] font-semibold tracking-wide transition-colors duration-150 ${
                        fullQuality
                          ? 'bg-blue-100 text-blue-600'
                          : 'hover:bg-gray-100 text-gray-400'
                      }`}
                    >
                      HD
                    </button>
                  </IconTooltip>
                )}
              </>
            )}
          </div>
          {isNewPin && (
            <button
              onClick={handleSubmit}
              disabled={isSubmitting || !comment.trim()}
              className="px-2.5 py-1 bg-blue-600 text-white rounded text-xs font-medium hover:bg-blue-700 transition-colors duration-150 disabled:opacity-50"
            >
              {isSubmitting ? 'Saving...' : 'Save'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
