/**
 * Shared helpers for the virtual-tour Pannellum viewers (editor + player).
 * DOM-only module — safe to import from client components.
 */

/**
 * Pannellum uploads the panorama to a WebGL texture, which requires a
 * CORS-enabled image. Pannellum requests panoramas with `crossOrigin:
 * 'anonymous'` (its default), and Supabase Storage serves public objects with
 * `Access-Control-Allow-Origin: *`, so remote images load directly from
 * Supabase's CDN — no same-origin proxy needed. (Previously these were routed
 * through /api/panorama-proxy, which streamed every full-size image through a
 * serverless function and burned host bandwidth; serving direct is free.)
 * Returned unchanged so local paths (placeholders, blob URLs) also pass through.
 */
export function panoramaSrc(url: string): string {
  return url;
}

/** Automatic reload attempts after a scene fails, before showing the error. */
export const MAX_AUTO_RETRIES = 2;

/**
 * Cache-busted variant of a panorama URL for reload attempt `attempt` (0 = the
 * plain URL). The first cold load of a large original can transiently fail, and
 * the browser may also hold a response cached by a non-CORS <img> request (e.g.
 * a thumbnail) that Pannellum's CORS XHR can't reuse — a fresh URL avoids both.
 */
export function panoramaRetrySrc(url: string, attempt: number): string {
  if (attempt <= 0 || url.startsWith('blob:') || url.startsWith('data:')) return url;
  return `${url}${url.includes('?') ? '&' : '?'}_retry=${attempt}`;
}

/** Pannellum error strings embed HTML (`<a href=…>`); reduce them to plain text. */
export function plainPannellumError(msg: string): string {
  return msg.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
}

export interface TourMarkerArgs {
  label: string;
  /** 'navigate' walks to another scene; 'info' opens a note. */
  kind?: 'navigate' | 'info';
  /** Editor-only: highlight the currently selected hotspot. */
  selected?: boolean;
  onClick: () => void;
}

const ARROW_SVG =
  '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m18 15-6-6-6 6"/></svg>';

const INFO_SVG =
  '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/></svg>';

/**
 * Build the DOM for a Biganto-style navigation marker: a glassy circular
 * button with an up-chevron plus a label pill underneath. Called by Pannellum,
 * which centers the wrapper element at the hotspot's pitch/yaw.
 */
export function buildTourHotspotMarker(hotSpotDiv: HTMLElement, args: TourMarkerArgs) {
  hotSpotDiv.classList.add('tour-nav-hotspot');

  // An information tag is deliberately quieter than a doorway: smaller, warm
  // rather than white, and it does not pulse. Pulsing says "walk here", and a
  // room with six material notes in it would be unreadable.
  const isInfo = args.kind === 'info';
  const size = isInfo ? 32 : 44;

  const ring = document.createElement('div');
  ring.style.cssText = [
    `width:${size}px`, `height:${size}px`, 'border-radius:9999px',
    isInfo ? 'background:rgba(245,158,11,.55)' : 'background:rgba(255,255,255,.22)',
    'backdrop-filter:blur(4px)', '-webkit-backdrop-filter:blur(4px)',
    `border:2px solid ${args.selected ? '#f97316' : isInfo ? 'rgba(255,237,213,.95)' : 'rgba(255,255,255,.9)'}`,
    'color:#fff', 'display:flex', 'align-items:center', 'justify-content:center',
    'cursor:pointer', 'transform:translate(-50%,-50%)',
    'box-shadow:0 2px 10px rgba(0,0,0,.35)',
    'transition:transform .15s ease, background .15s ease',
    args.selected ? 'background:rgba(249,115,22,.45)' : '',
  ].join(';');
  ring.innerHTML = isInfo ? INFO_SVG : ARROW_SVG;

  const halo = document.createElement('div');
  halo.style.cssText = [
    'position:absolute', 'left:0', 'top:0', `width:${size}px`, `height:${size}px`,
    'border-radius:9999px', 'border:2px solid rgba(255,255,255,.55)',
    'transform:translate(-50%,-50%)', 'pointer-events:none',
    isInfo ? 'display:none' : 'animation:tour-hotspot-pulse 2.2s ease-out infinite',
  ].join(';');

  const label = document.createElement('div');
  label.textContent = args.label;
  label.style.cssText = [
    'position:absolute', `top:${isInfo ? 20 : 26}px`, 'left:0', 'transform:translateX(-50%)',
    'padding:3px 10px', 'border-radius:9999px',
    'background:rgba(0,0,0,.55)', 'color:#fff',
    'font-size:12px', 'font-weight:600', 'white-space:nowrap',
    'pointer-events:none', 'backdrop-filter:blur(2px)',
    'box-shadow:0 1px 4px rgba(0,0,0,.3)',
  ].join(';');

  ring.addEventListener('mouseenter', () => { ring.style.transform = 'translate(-50%,-50%) scale(1.12)'; });
  ring.addEventListener('mouseleave', () => { ring.style.transform = 'translate(-50%,-50%)'; });
  ring.addEventListener('click', (e) => { e.stopPropagation(); args.onClick(); });

  hotSpotDiv.appendChild(halo);
  hotSpotDiv.appendChild(ring);
  hotSpotDiv.appendChild(label);
}
