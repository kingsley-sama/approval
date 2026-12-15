/**
 * Numbered comment markers for the Pannellum-based review surfaces
 * (360° panoramas and virtual tours).
 *
 * DOM-only module — no React, no server imports — so it is safe to pull into
 * any client component. Pannellum calls `createTooltipFunc` with the element it
 * has already positioned at the hotspot's pitch/yaw; everything below is just
 * the contents of that element.
 *
 * Shared on purpose: a reviewer should not be able to tell from a pin whether
 * they are looking at a single panorama or a point inside a tour.
 */

const ACTIVE_COLOR = '#f97316';   // orange-500
const RESOLVED_COLOR = '#22c55e'; // green-500

export interface CommentMarkerArgs {
  number: number;
  status: 'active' | 'resolved';
  selected: boolean;
  content: string;
  onClick: () => void;
}

/** Build the DOM for a numbered comment pin. */
export function buildCommentMarker(hotSpotDiv: HTMLElement, args: CommentMarkerArgs) {
  hotSpotDiv.classList.add('pano-hotspot');
  const marker = document.createElement('div');
  const color = args.status === 'resolved' ? RESOLVED_COLOR : ACTIVE_COLOR;
  marker.style.cssText = [
    'width:26px', 'height:26px', 'border-radius:9999px',
    `background:${color}`, 'color:#fff', 'display:flex',
    'align-items:center', 'justify-content:center',
    'font-size:12px', 'font-weight:700', 'cursor:pointer',
    'box-shadow:0 0 0 2px #fff, 0 2px 6px rgba(0,0,0,.4)',
    'transform:translate(-50%,-50%)',
    args.selected ? 'outline:3px solid rgba(255,255,255,.9)' : '',
    args.status === 'resolved' ? 'opacity:.85' : '',
  ].join(';');
  marker.textContent = String(args.number);
  marker.title = args.content;
  // Stop the click reaching the viewer surface, which would otherwise read it
  // as "place another pin here" while comment mode is on.
  marker.addEventListener('click', (e) => { e.stopPropagation(); args.onClick(); });
  hotSpotDiv.appendChild(marker);
}
