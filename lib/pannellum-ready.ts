'use client';

import { useCallback, useRef, useState } from 'react';

/**
 * Gates hotspot writes on "the viewer that is on screen right now has a live
 * scene".
 *
 * Pannellum's `addHotSpot` pushes onto the *loaded* scene's config, so calling
 * it against a viewer whose texture has not arrived yet throws `Cannot read
 * properties of undefined (reading 'push')` and the marker is silently lost. A
 * plain `isLoaded` boolean cannot gate that, for two reasons:
 *
 *  - The effect that rebuilds the viewer sets the flag back to false, but every
 *    other effect in the same commit still closes over the previous `true` — so
 *    markers are written to a viewer that has no scene yet.
 *  - When the rebuild happens while the flag is already `true`, the incoming
 *    scene's `load` sets it to `true` again, which is not a state change, so
 *    nothing re-runs and the markers never arrive at all.
 *
 * Numbering the viewers fixes both: the gate only opens for the generation that
 * is actually mounted, and each new generation's `load` is a distinct value, so
 * it reliably re-triggers the effects that depend on it.
 */
interface SceneReady {
  /** Viewer generation that reported `load`. */
  generation: number;
  /** Scene it loaded — multi-scene tours only; null for single-image viewers. */
  sceneId: string | null;
}

export interface ViewerSceneGate {
  /** Non-null once a viewer has reported `load`: what a loading overlay reads. */
  ready: SceneReady | null;
  /** Scene the live viewer has loaded, or null. Only meaningful behind the gate. */
  liveSceneId: string | null;
  /**
   * Whether hotspots may be written. Call it inside the effect rather than
   * during render: it checks a counter the viewer-building effect has already
   * advanced, which is exactly what makes a stale `ready` harmless.
   */
  canAddHotspots: () => boolean;
  /** Call while building a viewer; hand the result to `markLive`. */
  nextGeneration: () => number;
  /** Call from that viewer's `load`, with the generation it was built under. */
  markLive: (generation: number, sceneId?: string | null) => void;
  /** Call from `scenechange` — the incoming scene cannot take hotspots yet. */
  markLoading: () => void;
}

export function useViewerSceneGate(): ViewerSceneGate {
  const generationRef = useRef(0);
  const [ready, setReady] = useState<SceneReady | null>(null);

  const nextGeneration = useCallback(() => {
    setReady(null);
    return ++generationRef.current;
  }, []);

  const markLive = useCallback((generation: number, sceneId: string | null = null) => {
    setReady({ generation, sceneId });
  }, []);

  const markLoading = useCallback(() => setReady(null), []);

  const canAddHotspots = useCallback(
    () => ready != null && ready.generation === generationRef.current,
    [ready],
  );

  return {
    ready,
    liveSceneId: ready?.sceneId ?? null,
    canAddHotspots,
    nextGeneration,
    markLive,
    markLoading,
  };
}
