export const DEFAULT_SIDEBAR_WIDTH = 288;
export const MIN_SIDEBAR_WIDTH = 200;
export const MAX_SIDEBAR_WIDTH = 480;
export const MIN_MAIN_PANEL_WIDTH = 420;
export const SIDEBAR_KEYBOARD_STEP = 16;

/**
 * Returns the maximum allowed sidebar width for the given viewport width
 * while keeping at least MIN_MAIN_PANEL_WIDTH available for the request/response area.
 */
export function getEffectiveMaxSidebarWidth(viewportWidth?: number): number {
  if (
    typeof viewportWidth !== "number" ||
    !Number.isFinite(viewportWidth) ||
    viewportWidth <= 0
  ) {
    return MAX_SIDEBAR_WIDTH;
  }

  return Math.max(
    MIN_SIDEBAR_WIDTH,
    Math.min(MAX_SIDEBAR_WIDTH, Math.floor(viewportWidth - MIN_MAIN_PANEL_WIDTH))
  );
}

/**
 * Clamps a candidate sidebar width into the valid [MIN_SIDEBAR_WIDTH, maxWidth] range.
 */
export function clampSidebarWidth(
  width: number,
  viewportWidth?: number
): number {
  if (!Number.isFinite(width)) {
    return DEFAULT_SIDEBAR_WIDTH;
  }

  const maxWidth = getEffectiveMaxSidebarWidth(viewportWidth);
  const rounded = Math.round(width);
  if (rounded < MIN_SIDEBAR_WIDTH) {
    return MIN_SIDEBAR_WIDTH;
  }
  if (rounded > maxWidth) {
    return maxWidth;
  }
  return rounded;
}
