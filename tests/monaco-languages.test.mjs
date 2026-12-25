import { describe, it, expect } from 'vitest';
import {
  resolveEditorLanguage,
  buildEditorThemeRules,
} from '../packages/plugins/editor/src/utils/monaco-languages-helper.ts';

describe('monaco-languages-helper', () => {
  it('resolves Java, JSP, XML, properties, and common web/backend extensions accurately', () => {
    expect(resolveEditorLanguage('java')).toBe('java');
    expect(resolveEditorLanguage('MainService.java')).toBe('java');
    expect(resolveEditorLanguage('jsp')).toBe('jsp');
    expect(resolveEditorLanguage('D:\\app\\views\\index.jsp')).toBe('jsp');
    expect(resolveEditorLanguage('header.jspf')).toBe('jsp');
    expect(resolveEditorLanguage('custom.tag')).toBe('jsp');
    expect(resolveEditorLanguage('struts-config.xml')).toBe('xml');
    expect(resolveEditorLanguage('messages.tld')).toBe('xml');
    expect(resolveEditorLanguage('application.properties')).toBe('ini');
    expect(resolveEditorLanguage('query.sql')).toBe('sql');
    expect(resolveEditorLanguage('script.s')).toBe('boi-script');
    expect(resolveEditorLanguage('unknown.xyz')).toBe('plaintext');
  });

  it('produces readable dark theme rules even when light-mode defaults are passed', () => {
    const darkRules = buildEditorThemeRules('dark', {
      keyword: '#000080',
      variable: '#2a2a2a',
    });
    const kw = darkRules.find((r) => r.token === 'keyword');
    const v = darkRules.find((r) => r.token === 'variable');
    const jspDelim = darkRules.find((r) => r.token === 'delimiter.jsp');
    const elDelim = darkRules.find((r) => r.token === 'delimiter.el');
    const annotation = darkRules.find((r) => r.token === 'annotation');
    const typeId = darkRules.find((r) => r.token === 'type.identifier');

    expect(kw?.foreground).toBe('569CD6');
    expect(v?.foreground).toBe('9CDCFE');
    expect(jspDelim?.foreground).toBeTruthy();
    expect(elDelim?.foreground).toBeTruthy();
    expect(annotation?.foreground).toBeTruthy();
    expect(typeId?.foreground).toBe('4EC9B0');
  });

  it('produces complete light theme rules for Java and JSP tokens', () => {
    const lightRules = buildEditorThemeRules('light');
    expect(lightRules.find((r) => r.token === 'keyword')?.foreground).toBe('000080');
    expect(lightRules.find((r) => r.token === 'tag')?.foreground).toBe('800000');
    expect(lightRules.find((r) => r.token === 'attribute.name')?.foreground).toBe('E50000');
    expect(lightRules.find((r) => r.token === 'metatag.jsp')?.foreground).toBe('267F99');
  });
});
