export interface VirtualRowWindow {
  startRow: number;
  endRow: number;
  topSpacerHeight: number;
  bottomSpacerHeight: number;
  totalHeight: number;
}

export const EXCEL_DEFAULT_ROW_HEIGHT = 28;
export const EXCEL_DEFAULT_OVERSCAN = 15;

/**
 * Computes the visible row slice and spacer heights for a virtualized Excel table.
 */
export function computeVirtualRowWindow(
  totalRows: number,
  scrollTop: number,
  viewportHeight: number,
  rowHeight: number = EXCEL_DEFAULT_ROW_HEIGHT,
  overscan: number = EXCEL_DEFAULT_OVERSCAN
): VirtualRowWindow {
  const safeTotal = Math.max(0, Math.floor(totalRows || 0));
  const safeRowHeight = Math.max(1, rowHeight || EXCEL_DEFAULT_ROW_HEIGHT);
  const safeViewport = Math.max(safeRowHeight, viewportHeight || 600);
  const safeScrollTop = Math.max(0, scrollTop || 0);
  const safeOverscan = Math.max(0, Math.floor(overscan || 0));

  if (safeTotal === 0) {
    return {
      startRow: 0,
      endRow: 0,
      topSpacerHeight: 0,
      bottomSpacerHeight: 0,
      totalHeight: 0,
    };
  }

  const firstVisible = Math.floor(safeScrollTop / safeRowHeight);
  const visibleCount = Math.ceil(safeViewport / safeRowHeight);

  const startRow = Math.max(0, firstVisible - safeOverscan);
  const endRow = Math.min(safeTotal, firstVisible + visibleCount + safeOverscan);

  const topSpacerHeight = startRow * safeRowHeight;
  const bottomSpacerHeight = Math.max(0, (safeTotal - endRow) * safeRowHeight);
  const totalHeight = safeTotal * safeRowHeight;

  return {
    startRow,
    endRow,
    topSpacerHeight,
    bottomSpacerHeight,
    totalHeight,
  };
}
