'use client';

import React, { useRef, useState } from 'react';
import { Loader2, MapPin, Trash2, Upload, X } from 'lucide-react';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { xhrUpload } from '@/lib/upload';
import TourFloorPlan, { type FloorPlanPoint } from './tour-floor-plan';
import {
  clearTourFloorPlan,
  clearTourScenePlanPosition,
  getTourFloorPlanUploadUrl,
  setTourFloorPlan,
  setTourScenePlanPosition,
} from '@/app/actions/tour-floor-plan';

export interface PlanScene {
  id: string;
  name: string;
  planX: number | null;
  planY: number | null;
}

interface TourPlanModalProps {
  open: boolean;
  projectId: string;
  planUrl: string | null;
  scenes: PlanScene[];
  onClose: () => void;
  /** Re-read the workspace so the player and sidebar see the change. */
  onChanged: () => void | Promise<void>;
}

const ACCEPT = 'image/png,image/jpeg,image/webp,image/svg+xml';

/**
 * Set up the tour's floor plan: upload the drawing, then click each room onto
 * it. Positions are stored as percentages of the image, so the same placement
 * drives both the large plan here and the small minimap in the player.
 */
export default function TourPlanModal({
  open, projectId, planUrl, scenes, onClose, onChanged,
}: TourPlanModalProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Scene awaiting a click on the plan. */
  const [placingId, setPlacingId] = useState<string | null>(null);

  const placed = scenes.filter(s => s.planX != null && s.planY != null);
  const points: FloorPlanPoint[] = placed.map(s => ({
    id: s.id, name: s.name, x: s.planX as number, y: s.planY as number,
  }));

  const handleUpload = async (file: File) => {
    setBusy(true);
    setError(null);
    try {
      const signed = await getTourFloorPlanUploadUrl(projectId, file.name);
      if (!signed.success || !signed.signedUrl || !signed.storagePath) {
        setError(signed.error ?? 'Could not start the upload.');
        return;
      }
      await xhrUpload(file, signed.signedUrl, () => {});
      const saved = await setTourFloorPlan(projectId, signed.storagePath);
      if (!saved.success) {
        setError(saved.error ?? 'Could not save the plan.');
        return;
      }
      await onChanged();
    } catch {
      setError('The upload failed. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const handlePlaceAt = async (x: number, y: number) => {
    if (!placingId) return;
    const sceneId = placingId;
    setPlacingId(null);
    setBusy(true);
    const result = await setTourScenePlanPosition(sceneId, projectId, x, y);
    setBusy(false);
    if (!result.success) {
      setError(result.error ?? 'Could not place that room.');
      return;
    }
    await onChanged();
  };

  const handleUnplace = async (sceneId: string) => {
    setBusy(true);
    const result = await clearTourScenePlanPosition(sceneId, projectId);
    setBusy(false);
    if (!result.success) {
      setError(result.error ?? 'Could not remove that point.');
      return;
    }
    await onChanged();
  };

  const handleClearPlan = async () => {
    setBusy(true);
    const result = await clearTourFloorPlan(projectId);
    setBusy(false);
    if (!result.success) {
      setError(result.error ?? 'Could not remove the plan.');
      return;
    }
    setPlacingId(null);
    await onChanged();
  };

  return (
    <Dialog open={open} onOpenChange={o => { if (!o) { setPlacingId(null); setError(null); onClose(); } }}>
      <DialogContent className="max-w-4xl">
        <DialogHeader>
          <DialogTitle>Floor plan</DialogTitle>
        </DialogHeader>

        {error && (
          <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
        )}

        {!planUrl ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed border-border py-14 text-center">
            <div className="rounded-full bg-muted p-4">
              <MapPin className="size-7 text-muted-foreground" />
            </div>
            <div>
              <p className="text-sm font-medium">Upload the floor plan</p>
              <p className="mt-1 max-w-sm text-xs text-muted-foreground">
                A drawing of the property. Once it’s here you can click each room
                onto it, and visitors get a minimap showing where they are.
              </p>
            </div>
            <Button onClick={() => fileRef.current?.click()} disabled={busy} size="sm">
              {busy ? <Loader2 className="mr-1.5 size-3.5 animate-spin" /> : <Upload className="mr-1.5 size-3.5" />}
              {busy ? 'Uploading…' : 'Choose image'}
            </Button>
          </div>
        ) : (
          <div className="flex gap-4">
            {/* The plan itself */}
            <div className="min-w-0 flex-1">
              <div className="overflow-hidden rounded-lg border border-border bg-muted/40">
                <TourFloorPlan
                  planUrl={planUrl}
                  points={points}
                  placingId={placingId}
                  onPlaceAt={placingId ? handlePlaceAt : undefined}
                  onSelect={placingId ? undefined : handleUnplace}
                  className="max-h-[52vh]"
                />
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                {placingId
                  ? 'Click the plan to drop this room on it.'
                  : 'Pick a room on the right, then click its spot. Click a dot to take it off.'}
              </p>
            </div>

            {/* Rooms to place */}
            <div className="flex w-56 shrink-0 flex-col">
              <div className="mb-1.5 flex items-baseline justify-between">
                <span className="text-xs font-semibold">Rooms</span>
                <span className="text-[11px] text-muted-foreground">
                  {placed.length}/{scenes.length} placed
                </span>
              </div>
              <div className="max-h-[52vh] flex-1 space-y-1 overflow-y-auto pr-1">
                {scenes.map(scene => {
                  const isPlaced = scene.planX != null && scene.planY != null;
                  const isPlacing = scene.id === placingId;
                  return (
                    <div
                      key={scene.id}
                      className={`flex items-center gap-1.5 rounded-md border px-2 py-1.5 text-xs transition-colors ${
                        isPlacing ? 'border-blue-400 bg-blue-50' : 'border-border/60 hover:bg-muted/50'
                      }`}
                    >
                      <span
                        className={`size-2 shrink-0 rounded-full ${isPlaced ? 'bg-orange-500' : 'bg-muted-foreground/30'}`}
                        aria-hidden
                      />
                      <button
                        type="button"
                        onClick={() => setPlacingId(isPlacing ? null : scene.id)}
                        disabled={busy}
                        className="min-w-0 flex-1 truncate text-left disabled:opacity-50"
                        title={scene.name}
                      >
                        {scene.name}
                      </button>
                      {isPlaced && (
                        <button
                          type="button"
                          onClick={() => handleUnplace(scene.id)}
                          disabled={busy}
                          aria-label={`Take ${scene.name} off the plan`}
                          className="shrink-0 rounded p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
                        >
                          <X className="size-3" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              <Button
                variant="ghost"
                size="sm"
                onClick={handleClearPlan}
                disabled={busy}
                className="mt-2 text-red-600 hover:bg-red-50 hover:text-red-700"
              >
                <Trash2 className="mr-1.5 size-3.5" />
                Remove plan
              </Button>
              <p className="mt-1 text-[10px] leading-snug text-muted-foreground">
                Removing the plan also clears every placement, since the positions
                belong to that image.
              </p>
            </div>
          </div>
        )}

        <input
          ref={fileRef}
          type="file"
          accept={ACCEPT}
          className="hidden"
          onChange={e => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void handleUpload(file);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
