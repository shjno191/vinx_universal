import type * as Monaco from 'monaco-editor';

export interface CustomEditorColorSettings {
  function?: string;
  variable?: string;
  comment?: string;
  keyword?: string;
}

const EXTENSION_LANGUAGE_MAP: Record<string, string> = {
  // Java & JVM / Web (JSP, Struts, Spring)
  java: 'java',
  jsp: 'jsp',
  jspx: 'jsp',
  jspf: 'jsp',
  tag: 'jsp',
  tagx: 'jsp',
  tld: 'xml',
  xml: 'xml',
  xsd: 'xml',
  xsl: 'xml',
  xslt: 'xml',
  svg: 'xml',
  pom: 'xml',
  properties: 'ini',
  gradle: 'groovy',
  groovy: 'groovy',
  kt: 'kotlin',
  kts: 'kotlin',
  scala: 'scala',

  // Web & Scripting
  ts: 'typescript',
  tsx: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  vue: 'html',
  html: 'html',
  htm: 'html',
  css: 'css',
  scss: 'scss',
  less: 'less',
  json: 'json',
  jsonc: 'json',
  yaml: 'yaml',
  yml: 'yaml',
  md: 'markdown',
  markdown: 'markdown',

  // Data & Internal Scripts
  sql: 'sql',
  ddl: 'sql',
  dml: 'sql',
  s: 'boi-script',
  csv: 'csv',
  tsv: 'csv',

  // Shell & Config
  sh: 'shell',
  bash: 'shell',
  zsh: 'shell',
  bat: 'bat',
  cmd: 'bat',
  ps1: 'powershell',
  ini: 'ini',
  conf: 'ini',
  cfg: 'ini',
  env: 'ini',

  // Other common languages
  rs: 'rust',
  py: 'python',
  go: 'go',
  c: 'c',
  h: 'c',
  cpp: 'cpp',
  cc: 'cpp',
  hpp: 'cpp',
  cs: 'csharp',
  php: 'php',
  rb: 'ruby',
};

/**
 * Resolves a Monaco language ID from a file extension or file name/path.
 */
export function resolveEditorLanguage(extOrFileName: string): string {
  const raw = (extOrFileName || '').trim();
  if (!raw) return 'plaintext';
  const fileName = raw.split(/[/\\]/).pop() || raw;
  const ext = fileName.includes('.')
    ? fileName.slice(fileName.lastIndexOf('.') + 1).toLowerCase()
    : fileName.toLowerCase();
  return EXTENSION_LANGUAGE_MAP[ext] || 'plaintext';
}

const JAVA_KEYWORDS = [
  'abstract', 'assert', 'boolean', 'break', 'byte', 'case', 'catch', 'char',
  'class', 'const', 'continue', 'default', 'do', 'double', 'else', 'enum',
  'extends', 'final', 'finally', 'float', 'for', 'goto', 'if', 'implements',
  'import', 'instanceof', 'int', 'interface', 'long', 'native', 'new', 'package',
  'private', 'protected', 'public', 'record', 'return', 'sealed', 'non-sealed',
  'permits', 'short', 'static', 'strictfp', 'super', 'switch', 'synchronized',
  'this', 'throw', 'throws', 'transient', 'try', 'var', 'void', 'volatile',
  'while', 'yield', 'true', 'false', 'null',
];

const JAVA_TYPE_KEYWORDS = [
  'boolean', 'byte', 'char', 'double', 'float', 'int', 'long', 'short', 'void',
  'String', 'Object', 'Integer', 'Long', 'Double', 'Float', 'Boolean', 'Byte',
  'Short', 'Character', 'BigDecimal', 'BigInteger', 'List', 'ArrayList', 'Map',
  'HashMap', 'LinkedHashMap', 'Set', 'HashSet', 'Collection', 'Optional',
  'Stream', 'Date', 'LocalDate', 'LocalDateTime', 'Timestamp', 'Exception',
  'RuntimeException', 'Throwable', 'StringBuilder', 'StringBuffer',
];

const JAVA_MONARCH_LANGUAGE: Monaco.languages.IMonarchLanguage = {
  defaultToken: '',
  tokenPostfix: '.java',
  keywords: JAVA_KEYWORDS,
  typeKeywords: JAVA_TYPE_KEYWORDS,
  operators: [
    '=', '>', '<', '!', '~', '?', ':', '==', '<=', '>=', '!=',
    '&&', '||', '++', '--', '+', '-', '*', '/', '&', '|', '^', '%',
    '<<', '>>', '>>>', '+=', '-=', '*=', '/=', '&=', '|=', '^=',
    '%=', '<<=', '>>=', '>>>=', '->', '::',
  ],
  symbols: /[=><!~?:&|+\-*\/\^%]+/,
  escapes: /\\(?:[abfnrtv\\"']|x[0-9A-Fa-f]{1,4}|u[0-9A-Fa-f]{4}|U[0-9A-Fa-f]{8})/,
  digits: /\d+(_+\d+)*/,

  tokenizer: {
    root: [
      // Annotations (@Override, @Autowired, @SuppressWarnings, etc.)
      [/@[a-zA-Z_$][\w$.]*/, 'annotation'],

      // Method calls / declarations followed by '('
      [/[a-z_$][\w$]*(?=\s*\()/, {
        cases: {
          '@keywords': 'keyword',
          '@default': 'function',
        },
      }],

      // PascalCase class / interface / type identifiers
      [/[A-Z][\w$]*/, {
        cases: {
          '@typeKeywords': 'type.identifier',
          '@default': 'type.identifier',
        },
      }],

      // Identifiers and keywords
      [/[a-z_$][\w$]*/, {
        cases: {
          '@typeKeywords': 'keyword.type',
          '@keywords': 'keyword',
          '@default': 'identifier',
        },
      }],

      // Whitespace and comments
      { include: '@whitespace' },

      // Delimiters and operators
      [/[{}()\[\]]/, '@brackets'],
      [/[<>](?!@symbols)/, '@brackets'],
      [/@symbols/, {
        cases: {
          '@operators': 'operator',
          '@default': '',
        },
      }],

      // Numbers
      [/(@digits)[eE]([\-+]?(@digits))?[fFdD]?/, 'number.float'],
      [/(@digits)\.(@digits)([eE][\-+]?(@digits))?[fFdD]?/, 'number.float'],
      [/0[xX][0-9a-fA-F_]+[lL]?/, 'number.hex'],
      [/0[bB][01_]+[lL]?/, 'number.binary'],
      [/(@digits)[fFdDlL]?/, 'number'],

      // Delimiter
      [/[;,.]/, 'delimiter'],

      // Text blocks (Java 15+)
      [/"""/, { token: 'string.quote', next: '@textblock' }],

      // Strings
      [/"([^"\\]|\\.)*$/, 'string.invalid'],
      [/"/, { token: 'string.quote', next: '@string' }],

      // Characters
      [/'[^\\']'/, 'string'],
      [/(')(@escapes)(')/, ['string', 'string.escape', 'string']],
      [/'/, 'string.invalid'],
    ],

    whitespace: [
      [/[ \t\r\n]+/, 'white'],
      [/\/\*\*(?!\/)/, 'comment.doc', '@javadoc'],
      [/\/\*/, 'comment', '@comment'],
      [/\/\/.*$/, 'comment'],
    ],

    comment: [
      [/[^\/*]+/, 'comment'],
      [/\*\//, 'comment', '@pop'],
      [/[\/*]/, 'comment'],
    ],

    javadoc: [
      [/[^\/*@]+/, 'comment.doc'],
      [/@[a-zA-Z]+/, 'annotation'],
      [/\*\//, 'comment.doc', '@pop'],
      [/[\/*@]/, 'comment.doc'],
    ],

    string: [
      [/[^\\"]+/, 'string'],
      [/@escapes/, 'string.escape'],
      [/\\./, 'string.escape.invalid'],
      [/"/, { token: 'string.quote', next: '@pop' }],
    ],

    textblock: [
      [/"""/, { token: 'string.quote', next: '@pop' }],
      [/[^\\"]+/, 'string'],
      [/@escapes/, 'string.escape'],
      [/"/, 'string'],
    ],
  },
};

const JSP_MONARCH_LANGUAGE: Monaco.languages.IMonarchLanguage = {
  defaultToken: '',
  tokenPostfix: '.jsp',
  ignoreCase: false,
  javaKeywords: JAVA_KEYWORDS,
  jspDirectives: ['page', 'include', 'taglib', 'tag', 'attribute', 'variable'],
  elKeywords: ['true', 'false', 'null', 'empty', 'and', 'or', 'not', 'eq', 'ne', 'lt', 'gt', 'le', 'ge', 'div', 'mod', 'instanceof'],
  operators: [
    '=', '>', '<', '!', '~', '?', ':', '==', '<=', '>=', '!=',
    '&&', '||', '++', '--', '+', '-', '*', '/', '&', '|', '^', '%',
    '+=', '-=', '*=', '/=', '->', '::',
  ],
  symbols: /[=><!~?:&|+\-*\/\^%]+/,
  escapes: /\\(?:[abfnrtv\\"']|x[0-9A-Fa-f]{1,4}|u[0-9A-Fa-f]{4})/,

  tokenizer: {
    root: [
      // JSP Comments: <%-- ... --%>
      [/<%--/, 'comment.jsp', '@jspComment'],

      // HTML Comments: <!-- ... -->
      [/<!--/, 'comment.html', '@htmlComment'],

      // DOCTYPE
      [/<!DOCTYPE/i, 'metatag', '@doctype'],

      // JSP Directives: <%@ page / taglib / include ... %>
      [/<%@/, 'delimiter.jsp', '@jspDirective'],

      // JSP Expressions / Declarations / Scriptlets: <%= ... %>, <%! ... %>, <% ... %>
      [/<%[=!]/, 'delimiter.jsp', '@jspScriptlet'],
      [/<%/, 'delimiter.jsp', '@jspScriptlet'],

      // EL Expressions: ${ ... } and #{ ... }
      [/[\$#]\{/, 'delimiter.el', '@jspEl'],

      // Inline <script> and <style>
      [/<script\b/i, { token: 'tag', next: '@scriptTag' }],
      [/<style\b/i, { token: 'tag', next: '@styleTag' }],

      // JSTL / Struts / Custom JSP tags: <c:if>, <html:text>, </bean:write>
      [/<\/?[a-zA-Z_][\w-]*:[a-zA-Z_][\w-]*/, { token: 'metatag.jsp', next: '@htmlTag' }],

      // Standard HTML tags
      [/<\/?[a-zA-Z][\w-]*/, { token: 'tag', next: '@htmlTag' }],

      // HTML entities (&nbsp;, &lt;, etc.)
      [/&[a-zA-Z0-9#]+;/, 'constant'],

      // Plain text
      [/[^<&$#]+/, ''],
      [/[<&$#]/, ''],
    ],

    doctype: [
      [/>/, 'metatag', '@pop'],
      [/[^>]+/, 'metatag.content'],
    ],

    jspComment: [
      [/--%>/, 'comment.jsp', '@pop'],
      [/[^-]+/, 'comment.jsp'],
      [/./, 'comment.jsp'],
    ],

    htmlComment: [
      [/-->/, 'comment.html', '@pop'],
      [/[^-]+/, 'comment.html'],
      [/./, 'comment.html'],
    ],

    jspDirective: [
      [/%>/, 'delimiter.jsp', '@pop'],
      [/[a-zA-Z_]\w*/, {
        cases: {
          '@jspDirectives': 'keyword.directive',
          '@default': 'attribute.name',
        },
      }],
      [/=/, 'operator'],
      [/"([^"\\]|\\.)*"/, 'string'],
      [/'([^'\\]|\\.)*'/, 'string'],
      [/\s+/, 'white'],
    ],

    jspScriptlet: [
      [/%>/, 'delimiter.jsp', '@pop'],
      [/\/\*/, 'comment', '@javaBlockComment'],
      [/\/\/.*?(?=%>|$)/, 'comment'],
      [/@[a-zA-Z_$][\w$.]*/, 'annotation'],
      [/[a-z_$][\w$]*(?=\s*\()/, {
        cases: {
          '@javaKeywords': 'keyword',
          '@default': 'function',
        },
      }],
      [/[A-Z][\w$]*/, 'type.identifier'],
      [/[a-z_$][\w$]*/, {
        cases: {
          '@javaKeywords': 'keyword',
          '@default': 'identifier',
        },
      }],
      [/\d*\.\d+([eE][\-+]?\d+)?[fFdD]?/, 'number.float'],
      [/0[xX][0-9a-fA-F]+[lL]?/, 'number.hex'],
      [/\d+[lLfFdD]?/, 'number'],
      [/"/, 'string.quote', '@javaString'],
      [/'([^'\\]|\\.)*'/, 'string'],
      [/[{}()\[\]]/, '@brackets'],
      [/@symbols/, {
        cases: {
          '@operators': 'operator',
          '@default': '',
        },
      }],
      [/[;,.]/, 'delimiter'],
      [/\s+/, 'white'],
    ],

    javaBlockComment: [
      [/\*\//, 'comment', '@pop'],
      [/[^\/*]+/, 'comment'],
      [/[\/*]/, 'comment'],
    ],

    javaString: [
      [/[^\\"]+/, 'string'],
      [/@escapes/, 'string.escape'],
      [/\\./, 'string.escape.invalid'],
      [/"/, 'string.quote', '@pop'],
    ],

    jspEl: [
      [/\}/, 'delimiter.el', '@pop'],
      [/[a-zA-Z_]\w*(?=\s*\()/, 'function'],
      [/[a-zA-Z_]\w*/, {
        cases: {
          '@elKeywords': 'keyword',
          '@default': 'variable',
        },
      }],
      [/"([^"\\]|\\.)*"/, 'string'],
      [/'([^'\\]|\\.)*'/, 'string'],
      [/\d+(\.\d+)?/, 'number'],
      [/@symbols/, 'operator'],
      [/[()\[\].,]/, 'delimiter'],
      [/\s+/, 'white'],
    ],

    htmlTag: [
      [/\/?>/, 'tag', '@pop'],
      [/<%[=!]/, 'delimiter.jsp', '@jspScriptlet'],
      [/<%/, 'delimiter.jsp', '@jspScriptlet'],
      [/[\$#]\{/, 'delimiter.el', '@jspEl'],
      [/[a-zA-Z_:][\w.:-]*/, 'attribute.name'],
      [/=/, 'delimiter'],
      [/"/, 'attribute.value', '@attrDoubleQuote'],
      [/'/, 'attribute.value', '@attrSingleQuote'],
      [/\s+/, 'white'],
    ],

    attrDoubleQuote: [
      [/"/, 'attribute.value', '@pop'],
      [/<%[=!]/, 'delimiter.jsp', '@jspScriptlet'],
      [/<%/, 'delimiter.jsp', '@jspScriptlet'],
      [/[\$#]\{/, 'delimiter.el', '@jspEl'],
      [/[^"<$#]+/, 'attribute.value'],
      [/[<$#]/, 'attribute.value'],
    ],

    attrSingleQuote: [
      [/'/, 'attribute.value', '@pop'],
      [/<%[=!]/, 'delimiter.jsp', '@jspScriptlet'],
      [/<%/, 'delimiter.jsp', '@jspScriptlet'],
      [/[\$#]\{/, 'delimiter.el', '@jspEl'],
      [/[^'<$#]+/, 'attribute.value'],
      [/[<$#]/, 'attribute.value'],
    ],

    scriptTag: [
      [/>/, { token: 'tag', switchTo: '@scriptBody' }],
      [/[a-zA-Z_:][\w.:-]*/, 'attribute.name'],
      [/=/, 'delimiter'],
      [/"[^"]*"/, 'attribute.value'],
      [/'[^']*'/, 'attribute.value'],
      [/\s+/, 'white'],
    ],

    scriptBody: [
      [/<\/script>/i, { token: 'tag', next: '@pop' }],
      [/<%[=!]/, 'delimiter.jsp', '@jspScriptlet'],
      [/<%/, 'delimiter.jsp', '@jspScriptlet'],
      [/[\$#]\{/, 'delimiter.el', '@jspEl'],
      [/\/\/.*$/, 'comment'],
      [/\/\*/, 'comment', '@javaBlockComment'],
      [/\b(var|let|const|function|return|if|else|for|while|switch|case|break|continue|new|try|catch|finally|throw|typeof|this|true|false|null|undefined|async|await)\b/, 'keyword'],
      [/[a-zA-Z_$][\w$]*(?=\s*\()/, 'function'],
      [/"([^"\\]|\\.)*"/, 'string'],
      [/'([^'\\]|\\.)*'/, 'string'],
      [/\d+(\.\d+)?/, 'number'],
      [/[^<"'/\s]+/, ''],
      [/./, ''],
    ],

    styleTag: [
      [/>/, { token: 'tag', switchTo: '@styleBody' }],
      [/[a-zA-Z_:][\w.:-]*/, 'attribute.name'],
      [/=/, 'delimiter'],
      [/"[^"]*"/, 'attribute.value'],
      [/'[^']*'/, 'attribute.value'],
      [/\s+/, 'white'],
    ],

    styleBody: [
      [/<\/style>/i, { token: 'tag', next: '@pop' }],
      [/\/\*/, 'comment', '@javaBlockComment'],
      [/[a-zA-Z-]+(?=\s*:)/, 'attribute.name'],
      [/#[0-9a-fA-F]{3,8}\b/, 'number.hex'],
      [/\d+(\.\d+)?(px|em|rem|%|vh|vw)?/, 'number'],
      [/"[^"]*"/, 'string'],
      [/'[^']*'/, 'string'],
      [/[^<"'/\s]+/, ''],
      [/./, ''],
    ],
  },
};

const stripHash = (hex: string) => hex.replace(/^#/, '');

/**
 * Builds rich, readable Monaco theme token rules for both dark and light modes,
 * covering Java, JSP, HTML, XML, SQL, JS/TS, and BOI Script.
 */
export function buildEditorThemeRules(
  mode: 'dark' | 'light',
  customColors?: CustomEditorColorSettings
): Monaco.editor.ITokenThemeRule[] {
  const isDark = mode === 'dark';

  // Guard against light-mode defaults (#000080 keyword / #2a2a2a variable) making text unreadable on dark background
  const rawKeyword = (customColors?.keyword || '').toLowerCase();
  const rawVariable = (customColors?.variable || '').toLowerCase();
  const rawFunction = customColors?.function || '';
  const rawComment = customColors?.comment || '';

  const keywordColor =
    isDark && (!rawKeyword || rawKeyword === '#000080')
      ? '569CD6'
      : stripHash(rawKeyword || '#000080');

  const variableColor =
    isDark && (!rawVariable || rawVariable === '#2a2a2a')
      ? '9CDCFE'
      : stripHash(rawVariable || '#2a2a2a');

  const functionColor = stripHash(rawFunction || (isDark ? '#DCDCAA' : '#e27a00'));
  const commentColor = stripHash(rawComment || (isDark ? '#6A9955' : '#3F7F5F'));

  if (isDark) {
    return [
      { token: 'comment', foreground: commentColor, fontStyle: 'italic' },
      { token: 'comment.doc', foreground: '6A9955', fontStyle: 'italic' },
      { token: 'comment.jsp', foreground: '6A9955', fontStyle: 'italic' },
      { token: 'comment.html', foreground: '6A9955', fontStyle: 'italic' },
      { token: 'keyword', foreground: keywordColor, fontStyle: 'bold' },
      { token: 'keyword.type', foreground: '569CD6' },
      { token: 'keyword.directive', foreground: 'C586C0', fontStyle: 'bold' },
      { token: 'type', foreground: '4EC9B0' },
      { token: 'type.identifier', foreground: '4EC9B0' },
      { token: 'annotation', foreground: 'DCDCAA' },
      { token: 'function', foreground: functionColor },
      { token: 'entity.name.function', foreground: functionColor },
      { token: 'variable', foreground: variableColor },
      { token: 'identifier', foreground: 'D4D4D4' },
      { token: 'string', foreground: 'CE9178' },
      { token: 'string.quote', foreground: 'CE9178' },
      { token: 'string.escape', foreground: 'D7BA7D' },
      { token: 'number', foreground: 'B5CEA8' },
      { token: 'number.float', foreground: 'B5CEA8' },
      { token: 'number.hex', foreground: 'B5CEA8' },
      { token: 'constant', foreground: '4FC1FF' },
      { token: 'tag', foreground: '569CD6' },
      { token: 'metatag', foreground: 'C586C0' },
      { token: 'metatag.jsp', foreground: '4EC9B0', fontStyle: 'bold' },
      { token: 'attribute.name', foreground: '9CDCFE' },
      { token: 'attribute.value', foreground: 'CE9178' },
      { token: 'delimiter.jsp', foreground: 'F472B6', fontStyle: 'bold' },
      { token: 'delimiter.el', foreground: 'F59E0B', fontStyle: 'bold' },
      { token: 'operator', foreground: 'D4D4D4' },
    ];
  }

  return [
    { token: 'comment', foreground: commentColor, fontStyle: 'italic' },
    { token: 'comment.doc', foreground: '3F5FBF', fontStyle: 'italic' },
    { token: 'comment.jsp', foreground: '3F7F5F', fontStyle: 'italic' },
    { token: 'comment.html', foreground: '3F7F5F', fontStyle: 'italic' },
    { token: 'keyword', foreground: keywordColor, fontStyle: 'bold' },
    { token: 'keyword.type', foreground: '0000FF' },
    { token: 'keyword.directive', foreground: 'AF00DB', fontStyle: 'bold' },
    { token: 'type', foreground: '267F99' },
    { token: 'type.identifier', foreground: '267F99' },
    { token: 'annotation', foreground: '795E26' },
    { token: 'function', foreground: functionColor },
    { token: 'entity.name.function', foreground: functionColor },
    { token: 'variable', foreground: variableColor },
    { token: 'identifier', foreground: '1F2937' },
    { token: 'string', foreground: 'A31515' },
    { token: 'string.quote', foreground: 'A31515' },
    { token: 'string.escape', foreground: 'EE0000' },
    { token: 'number', foreground: '098658' },
    { token: 'number.float', foreground: '098658' },
    { token: 'number.hex', foreground: '098658' },
    { token: 'constant', foreground: '0070C1' },
    { token: 'tag', foreground: '800000' },
    { token: 'metatag', foreground: 'AF00DB' },
    { token: 'metatag.jsp', foreground: '267F99', fontStyle: 'bold' },
    { token: 'attribute.name', foreground: 'E50000' },
    { token: 'attribute.value', foreground: '0000FF' },
    { token: 'delimiter.jsp', foreground: 'C2185B', fontStyle: 'bold' },
    { token: 'delimiter.el', foreground: 'B45309', fontStyle: 'bold' },
    { token: 'operator', foreground: '000000' },
  ];
}

let languagesRegistered = false;

/**
 * Registers enhanced Monarch tokenizers and editor configurations for Java and JSP.
 */
export function registerEnhancedJavaAndJspLanguages(monacoInstance: typeof Monaco): void {
  if (languagesRegistered) return;
  languagesRegistered = true;

  // Ensure Java language is registered and equipped with full Monarch tokenizer
  if (!monacoInstance.languages.getLanguages().some((l) => l.id === 'java')) {
    monacoInstance.languages.register({
      id: 'java',
      extensions: ['.java'],
      aliases: ['Java', 'java'],
    });
  }
  monacoInstance.languages.setMonarchTokensProvider('java', JAVA_MONARCH_LANGUAGE);
  monacoInstance.languages.setLanguageConfiguration('java', {
    comments: {
      lineComment: '//',
      blockComment: ['/*', '*/'],
    },
    brackets: [
      ['{', '}'],
      ['[', ']'],
      ['(', ')'],
    ],
    autoClosingPairs: [
      { open: '{', close: '}' },
      { open: '[', close: ']' },
      { open: '(', close: ')' },
      { open: '"', close: '"', notIn: ['string'] },
      { open: "'", close: "'", notIn: ['string', 'comment'] },
    ],
  });

  // Register JSP language with mixed HTML + JSTL + Java Scriptlet + EL tokenizer
  if (!monacoInstance.languages.getLanguages().some((l) => l.id === 'jsp')) {
    monacoInstance.languages.register({
      id: 'jsp',
      extensions: ['.jsp', '.jspx', '.jspf', '.tag', '.tagx'],
      aliases: ['JSP', 'JavaServer Pages', 'jsp'],
      mimetypes: ['application/x-jsp', 'text/x-jsp'],
    });
  }
  monacoInstance.languages.setMonarchTokensProvider('jsp', JSP_MONARCH_LANGUAGE);
  monacoInstance.languages.setLanguageConfiguration('jsp', {
    comments: {
      blockComment: ['<%--', '--%>'],
    },
    brackets: [
      ['{', '}'],
      ['[', ']'],
      ['(', ')'],
      ['<', '>'],
    ],
    autoClosingPairs: [
      { open: '{', close: '}' },
      { open: '[', close: ']' },
      { open: '(', close: ')' },
      { open: '"', close: '"', notIn: ['string'] },
      { open: "'", close: "'", notIn: ['string', 'comment'] },
      { open: '<%', close: '%>' },
      { open: '${', close: '}' },
    ],
  });
}
