import { describe, expect, it } from 'vitest';
import {
  classifyDroppedFile,
  routeDroppedFiles,
} from '../packages/core/src/utils/drop-router.ts';
import {
  enqueueEditorDropPaths,
  consumeEditorDropPaths,
  enqueueSqlHelperLogPath,
  consumeSqlHelperLogPath,
} from '../packages/sdk/src/store.ts';
import {
  formatPasteSize,
  runChunkedPaste,
  splitTextIntoPasteChunks,
} from '../packages/plugins/editor/src/utils/large-paste-helper.ts';

describe('drop-router', () => {
  it('routes .log files to SQL-Helper, arbitrary text/unknown extensions to Editor, and ignores binary files', () => {
    expect(classifyDroppedFile('C:\\logs\\app.log')).toBe('sql-helper');
    expect(classifyDroppedFile('/var/log/SERVER.LOG')).toBe('sql-helper');
    expect(classifyDroppedFile('D:\\work\\Main.java')).toBe('editor');
    expect(classifyDroppedFile('D:\\work\\custom.xyz123')).toBe('editor');
    expect(classifyDroppedFile('D:\\work\\Makefile')).toBe('editor');
    expect(classifyDroppedFile('D:\\work\\archive.zip')).toBe('ignore');
    expect(classifyDroppedFile('D:\\work\\image.png')).toBe('ignore');
  });

  it('partitions mixed dropped paths cleanly', () => {
    const routed = routeDroppedFiles([
      'D:\\a.txt',
      'D:\\batch.log',
      'D:\\pic.jpg',
      'D:\\notes.foo',
    ]);
    expect(routed.sqlLogPath).toBe('D:\\batch.log');
    expect(routed.editorPaths).toEqual(['D:\\a.txt', 'D:\\notes.foo']);
    expect(routed.ignoredPaths).toEqual(['D:\\pic.jpg']);
  });

  it('enqueues and drains dropped file paths via the shared global queue without duplicates', () => {
    consumeEditorDropPaths();
    consumeSqlHelperLogPath();

    enqueueEditorDropPaths(['D:\\a.txt', 'D:\\b.java']);
    enqueueEditorDropPaths(['D:\\a.txt', 'D:\\c.custom']);
    expect(consumeEditorDropPaths()).toEqual(['D:\\a.txt', 'D:\\b.java', 'D:\\c.custom']);
    expect(consumeEditorDropPaths()).toEqual([]);

    enqueueSqlHelperLogPath('D:\\logs\\server.log');
    expect(consumeSqlHelperLogPath()).toBe('D:\\logs\\server.log');
    expect(consumeSqlHelperLogPath()).toBe('');
  });
});

describe('large-paste-helper', () => {
  it('splits large text into chunks and reports increasing progress up to 100%', async () => {
    const line = '0123456789'.repeat(10) + '\n';
    const bigText = line.repeat(60); // 6060 chars
    const chunks = splitTextIntoPasteChunks(bigText, 1500);
    expect(chunks.length).toBeGreaterThan(2);
    expect(chunks.join('')).toBe(bigText);

    const percents = [];
    const res = await runChunkedPaste({
      text: bigText,
      chunkSize: 1500,
      onProgress: (info) => percents.push(info.percent),
      isCancelled: () => false,
      yieldFrame: async () => {},
    });

    expect(res.cancelled).toBe(false);
    expect(res.text).toBe(bigText);
    expect(percents[percents.length - 1]).toBe(100);
    expect(percents.length).toBeGreaterThan(2);
  });

  it('aborts immediately when cancelled mid-paste', async () => {
    const bigText = 'abcdefghij\n'.repeat(500);
    let cancelled = false;
    let progressCalls = 0;

    const res = await runChunkedPaste({
      text: bigText,
      chunkSize: 1024,
      onProgress: () => {
        progressCalls++;
        if (progressCalls >= 2) cancelled = true;
      },
      isCancelled: () => cancelled,
      yieldFrame: async () => {},
    });

    expect(res.cancelled).toBe(true);
    expect(res.text).toBe('');
    expect(progressCalls).toBe(2);
    expect(formatPasteSize(512)).toBe('512 chars');
    expect(formatPasteSize(2048)).toBe('2.0 KB');
  });
});
