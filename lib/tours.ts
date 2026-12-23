/**
 * Pure mapping helpers shared by the tour editor, share page, and embed page:
 * turn DB rows (tour_scenes + tour_hotspots) into the TourPlayer's scene shape.
 */

import type { TourPlayerScene } from '@/components/tour/tour-player';

export interface TourSceneRow {
  id: string;
  name: string | null;
  image_path: string;
  image_filename: string | null;
  initial_pitch: number | null;
  initial_yaw: number | null;
  initial_hfov: number | null;
  /** Web-optimized copy, when one exists — preferred for display. */
  web_url?: string | null;
  /** Spot on the tour's floor plan, in percent; null when unplaced. */
  plan_x?: number | null;
  plan_y?: number | null;
}

export interface TourHotspotRow {
  id: string;
  scene_id: string;
  target_scene_id: string | null;
  kind?: 'navigate' | 'info' | null;
  pitch: number;
  yaw: number;
  label: string | null;
  body?: string | null;
  link_url?: string | null;
  target_pitch: number | null;
  target_yaw: number | null;
}

/**
 * The `kind` column is a plain text column with a CHECK constraint, so it
 * arrives typed as `string`. Anything unexpected reads as a navigation link,
 * which is what every row created before migration 027 is.
 */
export function asHotspotKind(value: string | null | undefined): 'navigate' | 'info' {
  return value === 'info' ? 'info' : 'navigate';
}

export function tourSceneName(scene: Pick<TourSceneRow, 'name' | 'image_filename'>): string {
  return scene.name || scene.image_filename || 'Scene';
}

export function mapScenesToPlayer(
  scenes: TourSceneRow[],
  hotspotsByScene: Record<string, TourHotspotRow[]>,
): TourPlayerScene[] {
  const nameById = new Map(scenes.map(s => [s.id, tourSceneName(s)]));
  return scenes.map((scene) => ({
    id: scene.id,
    name: tourSceneName(scene),
    url: scene.web_url || scene.image_path,
    initialPitch: scene.initial_pitch ?? 0,
    initialYaw: scene.initial_yaw ?? 0,
    initialHfov: scene.initial_hfov ?? 110,
    planX: scene.plan_x ?? null,
    planY: scene.plan_y ?? null,
    hotspots: (hotspotsByScene[scene.id] ?? [])
      // A navigation link whose target scene was deleted can't be walked, so
      // hide it. An information tag has no target and is always shown.
      .filter(h => h.kind === 'info' || nameById.has(h.target_scene_id ?? ''))
      .map(h => ({
        id: h.id,
        kind: h.kind === 'info' ? ('info' as const) : ('navigate' as const),
        pitch: h.pitch,
        yaw: h.yaw,
        label: h.label || nameById.get(h.target_scene_id ?? '') || 'Scene',
        body: h.body ?? null,
        linkUrl: h.link_url ?? null,
        targetSceneId: h.target_scene_id,
        targetPitch: h.target_pitch,
        targetYaw: h.target_yaw,
      })),
  }));
}
