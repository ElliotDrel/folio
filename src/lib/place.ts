import type { SelectionRect } from "../../shared/types.ts";

export interface Size {
	width: number;
	height: number;
}

const EDGE = 8;
const GAP = 8;
/** Clears the handles that phones draw under selected text. */
const TOUCH_GAP = 32;

/** Whether any of the selected text is on screen. */
export function isInView(rect: SelectionRect, area: Size): boolean {
	return rect.y < area.height && rect.y + rect.height > 0 && rect.x < area.width && rect.x + rect.width > 0;
}

/**
 * Where to put something that belongs to a selection. Above it for a mouse. Below it for touch, because
 * phones put their own menu above. Always inside the area.
 */
export function placeAt(rect: SelectionRect, size: Size, area: Size, touch: boolean): { left: number; top: number } {
	const gap = touch ? TOUCH_GAP : GAP;
	const above = rect.y - gap - size.height;
	const below = rect.y + rect.height + gap;
	const lowest = area.height - size.height - EDGE;
	const top = touch || (above < EDGE && below <= lowest) ? below : above;
	return {
		left: Math.max(EDGE, Math.min(rect.x, area.width - size.width - EDGE)),
		top: Math.max(EDGE, Math.min(top, lowest)),
	};
}
