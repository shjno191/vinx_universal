export const LARGE_PASTE_THRESHOLD = 100_000;
export const PASTE_CHUNK_SIZE = 65_536;

export interface PasteProgressInfo {
  percent: number;
  processedChars: number;
  totalChars: number;
  chunkIndex: number;
  totalChunks: number;
}

export interface ChunkedPasteParams {
  text: string;
  chunkSize?: number;
  onProgress: (info: PasteProgressInfo) => void;
  isCancelled: () => boolean;
  yieldFrame?: () => Promise<void>;
}

export interface ChunkedPasteResult {
  cancelled: boolean;
  text: string;
}

/**
 * Formats character/byte length into a readable label (B / KB / MB).
 */
export function formatPasteSize(length: number): string {
  if (length < 1024) return `${length} chars`;
  if (length < 1024 * 1024) return `${(length / 1024).toFixed(1)} KB`;
  return `${(length / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Splits a large string into chunks while preferring newline boundaries.
 */
export function splitTextIntoPasteChunks(
  text: string,
  chunkSize: number = PASTE_CHUNK_SIZE
): string[] {
  if (!text) return [];
  const safeSize = Math.max(1024, chunkSize);
  if (text.length <= safeSize) return [text];

  const chunks: string[] = [];
  let offset = 0;
  const len = text.length;

  while (offset < len) {
    let end = Math.min(offset + safeSize, len);
    if (end < len) {
      const nlIdx = text.lastIndexOf('\n', end);
      if (nlIdx > offset + Math.floor(safeSize * 0.5)) {
        end = nlIdx + 1;
      }
    }
    chunks.push(text.slice(offset, end));
    offset = end;
  }

  return chunks;
}

const defaultYieldFrame = (): Promise<void> =>
  new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => resolve());
    } else {
      setTimeout(resolve, 0);
    }
  });

/**
 * Processes a large pasted string in non-blocking async chunks,
 * reporting progress percentages and supporting immediate cancellation.
 */
export async function runChunkedPaste(
  params: ChunkedPasteParams
): Promise<ChunkedPasteResult> {
  const {
    text,
    chunkSize = PASTE_CHUNK_SIZE,
    onProgress,
    isCancelled,
    yieldFrame = defaultYieldFrame,
  } = params;

  const chunks = splitTextIntoPasteChunks(text, chunkSize);
  const totalChars = text.length;
  const totalChunks = chunks.length;

  if (totalChunks === 0) {
    return { cancelled: false, text: '' };
  }

  const collected: string[] = [];
  let processedChars = 0;

  for (let i = 0; i < totalChunks; i++) {
    if (isCancelled()) {
      return { cancelled: true, text: '' };
    }

    const chunk = chunks[i];
    collected.push(chunk);
    processedChars += chunk.length;

    const percent = Math.min(99, Math.round((processedChars / totalChars) * 100));
    onProgress({
      percent,
      processedChars,
      totalChars,
      chunkIndex: i + 1,
      totalChunks,
    });

    await yieldFrame();
  }

  if (isCancelled()) {
    return { cancelled: true, text: '' };
  }

  onProgress({
    percent: 100,
    processedChars: totalChars,
    totalChars,
    chunkIndex: totalChunks,
    totalChunks,
  });

  return { cancelled: false, text: collected.join('') };
}
