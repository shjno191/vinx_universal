import { describe, expect, it } from 'vitest';
import {
  groupSearchMatchesByFile,
  normalizeSearchRoot,
  renderHighlightedPreview,
} from '../packages/plugins/editor/src/utils/editor-search-helper.ts';

describe('editor-search-helper', () => {
  it('prefers projectRootPath over gitTabRepoPath when resolving search root', () => {
    expect(normalizeSearchRoot('D:\\work\\proj', 'D:\\work\\repo')).toBe('D:\\work\\proj');
    expect(normalizeSearchRoot('   ', 'D:\\work\\repo')).toBe('D:\\work\\repo');
    expect(normalizeSearchRoot('', '')).toBe('');
  });

  it('groups flat matches by file preserving order and splitting dir/fileName', () => {
    const grouped = groupSearchMatchesByFile([
      {
        path: 'src/utils/foo.ts',
        fullPath: 'D:\\proj\\src\\utils\\foo.ts',
        line: 10,
        column: 5,
        matchLength: 3,
        preview: 'const foo = 1;',
        previewMatchStart: 6,
      },
      {
        path: 'src/utils/foo.ts',
        fullPath: 'D:\\proj\\src\\utils\\foo.ts',
        line: 25,
        column: 1,
        matchLength: 3,
        preview: 'foo();',
        previewMatchStart: 0,
      },
      {
        path: 'README.md',
        fullPath: 'D:\\proj\\README.md',
        line: 1,
        column: 3,
        matchLength: 3,
        preview: '# foo',
        previewMatchStart: 2,
      },
    ]);

    expect(grouped).toHaveLength(2);
    expect(grouped[0].fileName).toBe('foo.ts');
    expect(grouped[0].dirPath).toBe('src/utils');
    expect(grouped[0].matches).toHaveLength(2);
    expect(grouped[1].fileName).toBe('README.md');
    expect(grouped[1].dirPath).toBe('');
  });

  it('escapes HTML and wraps exact character range in highlight markup', () => {
    const html = renderHighlightedPreview('<div class="x">hello</div>', 15, 5);
    expect(html).toBe(
      '&lt;div class=&quot;x&quot;&gt;<mark class="search-match-hl">hello</mark>&lt;/div&gt;'
    );

    const unicodeHtml = renderHighlightedPreview('\u5546\u54c1\u30b3\u30fc\u30c9 = 1', 0, 2);
    expect(unicodeHtml).toBe(
      '<mark class="search-match-hl">\u5546\u54c1</mark>\u30b3\u30fc\u30c9 = 1'
    );
  });
});
