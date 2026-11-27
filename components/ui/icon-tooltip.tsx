'use client';

import * as React from 'react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

interface IconTooltipProps {
  label: React.ReactNode;
  side?: 'top' | 'right' | 'bottom' | 'left';
  align?: 'start' | 'center' | 'end';
  sideOffset?: number;
  delayDuration?: number;
  disabled?: boolean;
  children: React.ReactElement;
  /** Anything else (handlers, ref, aria-*) is forwarded to `children`. */
  [prop: string]: unknown;
}

type AnyProps = Record<string, unknown>;

/**
 * Merge props a parent put on IconTooltip into the child element's own props,
 * the way Radix's Slot does: event handlers compose, className concatenates,
 * style merges, everything else is overridden.
 */
function mergeProps(childProps: AnyProps, slotProps: AnyProps): AnyProps {
  const merged: AnyProps = { ...childProps, ...slotProps };
  for (const key of Object.keys(slotProps)) {
    const slotValue = slotProps[key];
    const childValue = childProps[key];
    if (/^on[A-Z]/.test(key) && typeof slotValue === 'function' && typeof childValue === 'function') {
      merged[key] = (...args: unknown[]) => {
        (childValue as (...a: unknown[]) => void)(...args);
        (slotValue as (...a: unknown[]) => void)(...args);
      };
    } else if (key === 'className' && typeof slotValue === 'string' && typeof childValue === 'string') {
      merged[key] = `${childValue} ${slotValue}`;
    } else if (key === 'style') {
      merged[key] = { ...(childValue as object), ...(slotValue as object) };
    }
  }
  return merged;
}

/**
 * Wraps an icon-only trigger (button, link, etc.) with a small floating
 * tooltip. The child must accept a ref + standard event props so Radix can
 * forward them via `asChild`.
 *
 * An IconTooltip is often itself the child of a Radix `asChild` trigger
 * (`<PopoverTrigger asChild><IconTooltip><button/></IconTooltip>`). Radix
 * clones *this* element to attach its handlers and ref, so those props land
 * here and must be passed down to the real child — otherwise the trigger is
 * inert and the popover never opens.
 */
export function IconTooltip({
  label,
  side = 'bottom',
  align = 'center',
  sideOffset = 6,
  delayDuration = 200,
  disabled,
  children,
  ...forwarded
}: IconTooltipProps) {
  const child = Object.keys(forwarded).length
    ? React.cloneElement(
        children,
        mergeProps((children.props ?? {}) as AnyProps, forwarded as AnyProps),
      )
    : children;

  if (disabled || !label) return child;
  return (
    <Tooltip delayDuration={delayDuration}>
      <TooltipTrigger asChild>{child}</TooltipTrigger>
      <TooltipContent side={side} align={align} sideOffset={sideOffset}>
        {label}
      </TooltipContent>
    </Tooltip>
  );
}
