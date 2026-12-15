'use client';

import React, { useRef } from 'react';
import { MapPin } from 'lucide-react';

export interface FloorPlanPoint {
  id: string;
  name: string;
  /** Percent of the plan image, 0–100. */
  x: number;
  y: number;
}

interface TourFloorPlanProps {
  planUrl: string;
  points: FloorPlanPoint[];
  /** Point to mark as "you are here". */
  currentId?: string | null;
  /** Clicking a point travels there. */
  onSelect?: (id: string) => void;
  /**
   * Editor only: clicking anywhere on the plan reports the spot, in percent,
   * so the scene being placed can be dropped there.
   */
  onPlaceAt?: (x: number, y: number) => void;
  /** Highlighted as the one a click would place (editor). */
  placingId?: string | null;
  className?: string;
}

/**
 * The tour's floor plan with a dot per point.
 *
 * Positions are percentages rather than pixels, so the same numbers hold at
 * any rendered size — the minimap in the player is a few hundred pixels wide
 * while the editor shows the plan large enough to aim at, and neither needs to
 * know the image's natural dimensions.
 */
export default function TourFloorPlan({
  planUrl,
  points,
  currentId = null,
  onSelect,
  onPlaceAt,
  placingId = null,
  className = '',
}: TourFloorPlanProps) {
  const imgRef = useRef<HTMLImageElement | null>(null);

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!onPlaceAt) return;
    const el = imgRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 100;
    // A click in the letterboxed margin around the image is not a position.
    if (x < 0 || x > 100 || y < 0 || y > 100) return;
    onPlaceAt(Math.round(x * 10) / 10, Math.round(y * 10) / 10);
  };

  return (
    <div
      className={`relative select-none ${onPlaceAt ? 'cursor-crosshair' : ''} ${className}`}
      onClick={handleClick}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        ref={imgRef}
        src={planUrl}
        alt="Floor plan"
        className="block h-full w-full object-contain"
        draggable={false}
      />

      {points.map(point => {
        const isCurrent = point.id === currentId;
        const isPlacing = point.id === placingId;
        return (
          <button
            key={point.id}
            type="button"
            onClick={e => { e.stopPropagation(); onSelect?.(point.id); }}
            title={point.name}
            aria-label={point.name}
            aria-current={isCurrent ? 'true' : undefined}
            className="absolute -translate-x-1/2 -translate-y-1/2 transition-transform hover:scale-125"
            style={{ left: `${point.x}%`, top: `${point.y}%` }}
          >
            <span
              // Floor plans are overwhelmingly white, so an unvisited point is
              // dark with a white ring: it reads on a pale plan and the ring
              // keeps it visible on a dark one.
              className={`block rounded-full ring-2 ring-white shadow-[0_1px_4px_rgba(0,0,0,.5)] ${
                isCurrent
                  ? 'size-3.5 bg-orange-500'
                  : isPlacing
                  ? 'size-3 bg-blue-500'
                  : 'size-2.5 bg-slate-700'
              }`}
            />
            {isCurrent && (
              // Matches the navigation hotspots' pulse, so "you are here" reads
              // the same way inside the sphere and on the plan.
              <span
                className="pointer-events-none absolute left-1/2 top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-orange-400"
                style={{ animation: 'tour-hotspot-pulse 2.2s ease-out infinite' }}
              />
            )}
          </button>
        );
      })}

      {points.length === 0 && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span className="flex items-center gap-1.5 rounded-md bg-black/60 px-2.5 py-1 text-[11px] font-medium text-white">
            <MapPin size={11} />
            No points placed yet
          </span>
        </div>
      )}
    </div>
  );
}
