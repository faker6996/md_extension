import markdownIt, { type Token as MdToken } from 'markdown-it';
import { full as emoji } from 'markdown-it-emoji';
import hljs from 'highlight.js/lib/common';
import katex from 'katex';
import sanitizeHtml from 'sanitize-html';
import texmath from 'markdown-it-texmath';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { pathToFileURL } from 'url';
import * as zlib from 'zlib';

type ImageRowItemRange = {
  start: number;
  end: number;
};

type ImageRowTokenMeta = {
  mdxImageRowItems?: ImageRowItemRange[];
};

function getTokenImageRowItems(token: MdToken | undefined): ImageRowItemRange[] | null {
  const meta = token?.meta as ImageRowTokenMeta | null | undefined;
  return meta?.mdxImageRowItems ?? null;
}

function setTokenImageRowItems(token: MdToken, items: ImageRowItemRange[]): void {
  const nextMeta: ImageRowTokenMeta = {
    ...((token.meta as ImageRowTokenMeta | null | undefined) ?? {}),
    mdxImageRowItems: items,
  };
  token.meta = nextMeta;
}

function isImageRowSeparatorToken(token: MdToken): boolean {
  return (
    token.type === 'softbreak' ||
    token.type === 'hardbreak' ||
    (token.type === 'text' && token.content.trim().length === 0)
  );
}

function collectImageRowItemRanges(children: MdToken[] | null): ImageRowItemRange[] | null {
  if (!children || children.length === 0) {
    return null;
  }

  const items: ImageRowItemRange[] = [];
  let index = 0;

  while (index < children.length) {
    while (index < children.length && isImageRowSeparatorToken(children[index])) {
      index += 1;
    }

    if (index >= children.length) {
      break;
    }

    if (children[index].type === 'image') {
      items.push({ start: index, end: index + 1 });
      index += 1;
      continue;
    }

    if (
      children[index].type === 'link_open' &&
      children[index + 1]?.type === 'image' &&
      children[index + 2]?.type === 'link_close'
    ) {
      items.push({ start: index, end: index + 3 });
      index += 3;
      continue;
    }

    return null;
  }

  return items.length >= 2 ? items : null;
}

function createHtmlInlineToken(referenceToken: MdToken, content: string): MdToken {
  const tokenConstructor = referenceToken.constructor as new (
    type: string,
    tag: string,
    nesting: 0
  ) => MdToken;
  const token = new tokenConstructor('html_inline', '', 0);
  token.content = content;
  return token;
}

function getImageRowItems(tokens: MdToken[], idx: number): ImageRowItemRange[] | null {
  const paragraphOpen = tokens[idx];
  if (!paragraphOpen || paragraphOpen.type !== 'paragraph_open') {
    return null;
  }

  const cachedItems = getTokenImageRowItems(paragraphOpen);
  if (cachedItems) {
    return cachedItems;
  }

  const inlineToken = tokens[idx + 1];
  const paragraphClose = tokens[idx + 2];
  if (
    !inlineToken ||
    !paragraphClose ||
    inlineToken.type !== 'inline' ||
    paragraphClose.type !== 'paragraph_close'
  ) {
    return null;
  }

  const items = collectImageRowItemRanges(inlineToken.children);
  if (!items) {
    return null;
  }

  setTokenImageRowItems(paragraphOpen, items);
  setTokenImageRowItems(inlineToken, items);
  setTokenImageRowItems(paragraphClose, items);
  return items;
}

export function stripYamlFrontmatter(
  content: string,
  preserveLineCount: boolean = false
): string {
  const match = content.match(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/);
  if (!match) {
    return content;
  }

  const matchedBlock = match[0];
  if (!preserveLineCount) {
    return content.slice(matchedBlock.length);
  }

  const lineCount = (matchedBlock.match(/\n/g) ?? []).length;
  return '\n'.repeat(lineCount) + content.slice(matchedBlock.length);
}

export function slugifyHeading(text: string): string {
  const slug = text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return slug || 'section';
}

function highlightCodeHtml(content: string, language: string): { html: string; highlighted: boolean } {
  const normalizedLang = language.trim().toLowerCase();
  if (normalizedLang && hljs.getLanguage(normalizedLang)) {
    try {
      const result = hljs.highlight(content, {
        language: normalizedLang,
        ignoreIllegals: true,
      });
      return { html: result.value, highlighted: true };
    } catch {
      // Fall back to escaped plain code.
    }
  }

  return { html: escapeHtml(content), highlighted: false };
}

function renderCodeBlockCard(
  content: string,
  language: string,
  includeCopyButton: boolean,
  sourceLine?: number
): string {
  const escapedLanguage = escapeHtml(language);
  const { html: renderedCode, highlighted } = highlightCodeHtml(content, language);
  const classes: string[] = [];
  if (highlighted) {
    classes.push('hljs');
  }
  if (language) {
    classes.push(`language-${escapedLanguage}`);
  }
  const codeClass = classes.length > 0 ? ` class="${classes.join(' ')}"` : '';
  const sourceLineAttr =
    typeof sourceLine === 'number' ? ` data-source-line="${sourceLine}"` : '';
  const languageLabel = language
    ? `<span class="mdx-code-language">${escapedLanguage}</span>`
    : '<span class="mdx-code-language"></span>';
  const copyButton = includeCopyButton
    ? [
        '    <button type="button" class="mdx-copy-button" aria-label="Copy code block" title="Copy code block">',
        '      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">',
        '        <path d="M9 9h9v11H9z"></path>',
        '        <path d="M6 4h9v2H8v11H6z"></path>',
        '      </svg>',
        '    </button>',
      ].join('\n')
    : '    <span class="mdx-code-toolbar-spacer" aria-hidden="true"></span>';

  return [
    `<div class="mdx-code-block"${sourceLineAttr}>`,
    '  <div class="mdx-code-toolbar">',
    `    ${languageLabel}`,
    copyButton,
    '  </div>',
    `  <pre><code${codeClass}>${renderedCode}</code></pre>`,
    '</div>',
  ].join('\n');
}

const CALLOUT_LABELS: Record<string, string> = {
  note: 'Note',
  tip: 'Tip',
  important: 'Important',
  warning: 'Warning',
  caution: 'Caution',
};

interface TrustedHtmlStore {
  stash: (html: string) => string;
  restore: (html: string) => string;
}

function createTrustedHtmlStore(): TrustedHtmlStore {
  const nonce = crypto.randomBytes(8).toString('hex');
  const snippets: string[] = [];
  return {
    stash(html: string): string {
      const index = snippets.length;
      snippets.push(html);
      return `MDXSAFE${nonce}I${index}E`;
    },
    restore(html: string): string {
      return html.replace(
        new RegExp(`MDXSAFE${nonce}I(\\d+)E`, 'g'),
        (_match, rawIndex: string) => snippets[Number(rawIndex)] ?? ''
      );
    },
  };
}

function createMarkdownParser(
  allowRawHtml: boolean,
  renderTarget: RenderTarget,
  trustedStore?: TrustedHtmlStore
) {
  const wrapTrusted = (html: string): string => (trustedStore ? trustedStore.stash(html) : html);

  const parser = new markdownIt({
    html: allowRawHtml,
    linkify: true,
    typographer: true,
    breaks: true,
  })
    .use(emoji)
    .use(texmath, {
      engine: {
        renderToString: (tex: string, options?: { displayMode?: boolean }) =>
          wrapTrusted(
            katex.renderToString(tex, {
              displayMode: Boolean(options?.displayMode),
              throwOnError: false,
              strict: 'ignore',
            })
          ),
      },
      delimiters: 'dollars',
    });

  const defaultParagraphOpen =
    parser.renderer.rules.paragraph_open ??
    ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));
  const defaultParagraphClose =
    parser.renderer.rules.paragraph_close ??
    ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));
  const defaultFence =
    parser.renderer.rules.fence ??
    ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));
  const defaultCodeBlock =
    parser.renderer.rules.code_block ??
    ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));
  const defaultBlockquoteOpen =
    parser.renderer.rules.blockquote_open ??
    ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));
  const defaultBlockquoteClose =
    parser.renderer.rules.blockquote_close ??
    ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));

  parser.core.ruler.after('inline', 'mdx_heading_ids', (state) => {
    const slugCounts = new Map<string, number>();

    for (let index = 0; index < state.tokens.length; index += 1) {
      const token = state.tokens[index];
      if (token.type !== 'heading_open') {
        continue;
      }

      const inlineToken = state.tokens[index + 1];
      if (!inlineToken || inlineToken.type !== 'inline') {
        continue;
      }

      const baseSlug = slugifyHeading(inlineToken.content);
      const count = slugCounts.get(baseSlug) ?? 0;
      slugCounts.set(baseSlug, count + 1);
      const uniqueSlug = count === 0 ? baseSlug : `${baseSlug}-${count}`;
      token.attrSet('id', uniqueSlug);
    }
  });

  parser.core.ruler.after('mdx_heading_ids', 'mdx_task_lists', (state) => {
    const listStack: MdToken[] = [];

    for (let index = 0; index < state.tokens.length; index += 1) {
      const token = state.tokens[index];
      if (token.type === 'bullet_list_open' || token.type === 'ordered_list_open') {
        listStack.push(token);
        continue;
      }
      if (token.type === 'bullet_list_close' || token.type === 'ordered_list_close') {
        listStack.pop();
        continue;
      }

      if (token.type !== 'list_item_open') {
        continue;
      }

      const paragraphOpen = state.tokens[index + 1];
      const inlineToken = state.tokens[index + 2];
      if (
        !paragraphOpen ||
        !inlineToken ||
        paragraphOpen.type !== 'paragraph_open' ||
        inlineToken.type !== 'inline' ||
        !inlineToken.children ||
        inlineToken.children.length === 0
      ) {
        continue;
      }

      const firstChild = inlineToken.children[0];
      if (firstChild.type !== 'text') {
        continue;
      }

      const taskMatch = firstChild.content.match(/^\[([ xX])\]\s+/);
      if (!taskMatch) {
        continue;
      }

      const checked = taskMatch[1].toLowerCase() === 'x';
      firstChild.content = firstChild.content.slice(taskMatch[0].length);
      const checkboxHtml = wrapTrusted(
        `<input type="checkbox" class="mdx-task-checkbox" disabled${checked ? ' checked' : ''} />`
      ) + ' ';
      inlineToken.children.unshift(createHtmlInlineToken(firstChild, checkboxHtml));
      token.attrJoin('class', 'mdx-task-item');

      const parentList = listStack[listStack.length - 1];
      if (parentList) {
        const existingClasses = String(parentList.attrGet('class') ?? '')
          .split(/\s+/)
          .filter(Boolean);
        if (!existingClasses.includes('mdx-task-list')) {
          parentList.attrJoin('class', 'mdx-task-list');
        }
      }
    }
  });

  parser.core.ruler.after('mdx_task_lists', 'mdx_callouts', (state) => {
    const calloutStack: Array<string | null> = [];

    for (let index = 0; index < state.tokens.length; index += 1) {
      const token = state.tokens[index];
      if (token.type === 'blockquote_open') {
        const paragraphOpen = state.tokens[index + 1];
        const inlineToken = state.tokens[index + 2];
        let calloutType: string | null = null;

        if (
          paragraphOpen?.type === 'paragraph_open' &&
          inlineToken?.type === 'inline' &&
          inlineToken.children &&
          inlineToken.children.length > 0
        ) {
          const firstChild = inlineToken.children[0];
          const match =
            firstChild.type === 'text'
              ? firstChild.content.match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*$/i)
              : null;
          if (match) {
            calloutType = match[1].toLowerCase();
            inlineToken.children.shift();
            if (inlineToken.children[0]?.type === 'softbreak') {
              inlineToken.children.shift();
            }
          }
        }

        if (calloutType) {
          token.meta = {
            ...(token.meta ?? {}),
            mdxCalloutType: calloutType,
          };
        }
        calloutStack.push(calloutType);
      } else if (token.type === 'blockquote_close') {
        const calloutType = calloutStack.pop() ?? null;
        if (calloutType) {
          token.meta = {
            ...(token.meta ?? {}),
            mdxCalloutType: calloutType,
          };
        }
      }
    }
  });

  parser.core.ruler.after('mdx_callouts', 'mdx_image_rows', (state) => {
    for (let index = 0; index < state.tokens.length; index += 1) {
      const items = getImageRowItems(state.tokens, index);
      if (!items) {
        continue;
      }

      const inlineToken = state.tokens[index + 1];
      const children = inlineToken.children;
      if (!children || children.length === 0) {
        continue;
      }

      const rowChildren: MdToken[] = [];
      for (const item of items) {
        rowChildren.push(createHtmlInlineToken(children[item.start], '<span class="mdx-image-row-item">'));
        rowChildren.push(...children.slice(item.start, item.end));
        rowChildren.push(createHtmlInlineToken(children[item.start], '</span>'));
      }

      inlineToken.children = rowChildren;
    }
  });

  if (renderTarget === 'preview') {
    const syncTokenTypes = new Set([
      'heading_open',
      'paragraph_open',
      'blockquote_open',
      'table_open',
      'bullet_list_open',
      'ordered_list_open',
      'hr',
    ]);

    parser.core.ruler.after('mdx_image_rows', 'mdx_source_lines', (state) => {
      for (const token of state.tokens) {
        if (token.map && token.map.length > 0 && syncTokenTypes.has(token.type)) {
          token.attrSet('data-source-line', String(token.map[0]));
        }
      }
    });
  }

  parser.renderer.rules.paragraph_open = (tokens, idx, options, env, self) => {
    if (getImageRowItems(tokens, idx)) {
      const lineAttr =
        renderTarget === 'preview' && tokens[idx].map ? ` data-source-line="${tokens[idx].map[0]}"` : '';
      return `<div class="mdx-image-row"${lineAttr}>`;
    }
    return defaultParagraphOpen(tokens, idx, options, env, self);
  };

  parser.renderer.rules.paragraph_close = (tokens, idx, options, env, self) => {
    if (getTokenImageRowItems(tokens[idx])) {
      return '</div>';
    }
    return defaultParagraphClose(tokens, idx, options, env, self);
  };

  parser.renderer.rules.blockquote_open = (tokens, idx, options, env, self) => {
    const meta = tokens[idx].meta as { mdxCalloutType?: string } | null | undefined;
    if (meta?.mdxCalloutType) {
      const calloutType = meta.mdxCalloutType;
      const label = CALLOUT_LABELS[calloutType] ?? calloutType.toUpperCase();
      const lineAttr =
        renderTarget === 'preview' && tokens[idx].map ? ` data-source-line="${tokens[idx].map[0]}"` : '';
      return `<div class="mdx-callout mdx-callout-${escapeHtml(calloutType)}"${lineAttr}><div class="mdx-callout-title">${escapeHtml(label)}</div>`;
    }
    return defaultBlockquoteOpen(tokens, idx, options, env, self);
  };

  parser.renderer.rules.blockquote_close = (tokens, idx, options, env, self) => {
    const meta = tokens[idx].meta as { mdxCalloutType?: string } | null | undefined;
    if (meta?.mdxCalloutType) {
      return '</div>';
    }
    return defaultBlockquoteClose(tokens, idx, options, env, self);
  };

  parser.renderer.rules.fence = (tokens, idx, options, env, self) => {
    if (
      renderTarget !== 'preview' &&
      renderTarget !== 'pdf' &&
      renderTarget !== 'image' &&
      renderTarget !== 'html'
    ) {
      return defaultFence(tokens, idx, options, env, self);
    }

    const token = tokens[idx];
    const language = token.info.trim().split(/\s+/)[0] ?? '';
    const sourceLine = renderTarget === 'preview' && token.map ? token.map[0] : undefined;
    return wrapTrusted(
      renderCodeBlockCard(token.content, language, renderTarget === 'preview', sourceLine)
    );
  };

  parser.renderer.rules.code_block = (tokens, idx, options, env, self) => {
    if (
      renderTarget !== 'preview' &&
      renderTarget !== 'pdf' &&
      renderTarget !== 'image' &&
      renderTarget !== 'html'
    ) {
      return defaultCodeBlock(tokens, idx, options, env, self);
    }

    const token = tokens[idx];
    const sourceLine = renderTarget === 'preview' && token.map ? token.map[0] : undefined;
    return wrapTrusted(
      renderCodeBlockCard(token.content, '', renderTarget === 'preview', sourceLine)
    );
  };

  return parser;
}

export type RenderThemeMode = 'light' | 'dark';
export type RenderTarget = 'preview' | 'pdf' | 'image' | 'html';
export type RenderContentWidth = 'fluid' | 'readable';

export interface MarkdownHtmlOptions {
  wrapCodeBlocks?: boolean;
  allowRawHtml?: boolean;
  scriptNonce?: string;
  styleNonce?: string;
  plantUmlServerUrl?: string;
  renderTarget?: RenderTarget;
  themeMode?: RenderThemeMode;
  contentWidth?: RenderContentWidth;
  mermaidScriptUrl?: string;
  katexCssUrl?: string;
  inlineKatexCss?: boolean;
}

// PlantUML encoding for server API
export function encodePlantUml(uml: string): string {
  // Simple encoding: compress and base64 encode for PlantUML server
  // PlantUML uses a special encoding: deflate + custom base64
  const compressed = zlib.deflateSync(Buffer.from(uml, 'utf-8'), { level: 9 });

  // PlantUML uses a modified base64 alphabet
  const encode64 = (num: number): string => {
    const chars = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_';
    return chars.charAt(num & 0x3f);
  };

  let result = '';
  for (let i = 0; i < compressed.length; i += 3) {
    const b1 = compressed[i];
    const b2 = i + 1 < compressed.length ? compressed[i + 1] : 0;
    const b3 = i + 2 < compressed.length ? compressed[i + 2] : 0;

    result += encode64(b1 >> 2);
    result += encode64(((b1 & 0x3) << 4) | (b2 >> 4));
    result += encode64(((b2 & 0xf) << 2) | (b3 >> 6));
    result += encode64(b3);
  }

  return result;
}

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function encodeHtmlDataValue(input: string): string {
  return Buffer.from(input, 'utf-8').toString('base64');
}

function normalizePlantUmlServerUrl(serverUrl?: string): string | null {
  const normalized = serverUrl?.trim() ?? '';
  if (!normalized) {
    return null;
  }

  if (normalized.endsWith('/svg')) {
    return normalized.slice(0, -4).replace(/\/+$/, '');
  }

  if (normalized.endsWith('/png')) {
    return normalized.slice(0, -4).replace(/\/+$/, '');
  }

  return normalized.replace(/\/+$/, '');
}

export function buildPlantUmlSvgUrl(code: string, serverUrl?: string): string | null {
  const normalizedServerUrl = normalizePlantUmlServerUrl(serverUrl);
  if (!normalizedServerUrl) {
    return null;
  }

  const plantUmlSource = /@startuml[\s\S]*@enduml/.test(code)
    ? code
    : `@startuml\n${code}\n@enduml`;
  const encoded = encodePlantUml(plantUmlSource.trim());
  return `${normalizedServerUrl}/svg/${encoded}`;
}

function sanitizeRawHtml(content: string): string {
  const allowedTags = new Set([
    ...sanitizeHtml.defaults.allowedTags,
    'details',
    'summary',
    'div',
    'span',
    'table',
    'thead',
    'tbody',
    'tfoot',
    'tr',
    'th',
    'td',
    'colgroup',
    'col',
    'figure',
    'figcaption',
    'kbd',
    'samp',
    'var',
    'mark',
    'ins',
    'del',
    'u',
    'sub',
    'sup',
    'center',
  ]);

  return sanitizeHtml(content, {
    allowedTags: [...allowedTags],
    allowedAttributes: {
      // eslint-disable-next-line @typescript-eslint/naming-convention
      '*': [
        'id',
        'class',
        'title',
        'lang',
        'dir',
        'align',
        'data-source-line',
        'data-mdx-mermaid',
        'data-mdx-mermaid-source',
      ],
      a: ['href', 'name', 'target', 'rel', 'title'],
      img: ['src', 'alt', 'title', 'width', 'height', 'align'],
      div: ['align'],
      p: ['align'],
      span: ['align'],
      table: ['width', 'align', 'cellpadding', 'cellspacing'],
      col: ['width', 'span'],
      colgroup: ['span', 'width'],
      td: ['width', 'height', 'align', 'valign', 'colspan', 'rowspan'],
      th: ['width', 'height', 'align', 'valign', 'colspan', 'rowspan', 'scope'],
      ol: ['start', 'type'],
      li: ['value'],
      details: ['open'],
    },
    allowedSchemes: ['http', 'https', 'mailto', 'tel', 'file', 'data'],
    allowedSchemesByTag: {
      img: ['http', 'https', 'data', 'file'],
    },
    allowProtocolRelative: false,
    disallowedTagsMode: 'escape',
    parseStyleAttributes: false,
    transformTags: {
      a: sanitizeHtml.simpleTransform('a', { rel: 'noopener noreferrer' }, true),
    },
    exclusiveFilter(frame) {
      if (frame.tag === 'a' && !frame.attribs.href) {
        return true;
      }
      return false;
    },
  });
}

interface StaticThemePalette {
  background: string;
  foreground: string;
  blockQuoteBackground: string;
  codeBackground: string;
  link: string;
  separator: string;
  panelBorder: string;
  description: string;
  inactiveSelectionBackground: string;
  error: string;
  success: string;
  warning: string;
}

function getStaticThemePalette(themeMode: RenderThemeMode): StaticThemePalette {
  if (themeMode === 'dark') {
    return {
      background: '#0f172a',
      foreground: '#e5e7eb',
      blockQuoteBackground: 'rgba(30, 41, 59, 0.72)',
      codeBackground: 'rgba(30, 41, 59, 0.92)',
      link: '#93c5fd',
      separator: '#475569',
      panelBorder: '#4b5563',
      description: '#cbd5e1',
      inactiveSelectionBackground: '#334155',
      error: '#f87171',
      success: '#4ade80',
      warning: '#fbbf24',
    };
  }

  return {
    background: '#ffffff',
    foreground: '#1f2937',
    blockQuoteBackground: '#f8fafc',
    codeBackground: '#f5f5f5',
    link: '#2563eb',
    separator: '#d1d5db',
    panelBorder: '#cbd5e1',
    description: '#475569',
    inactiveSelectionBackground: '#dbeafe',
    error: '#dc2626',
    success: '#16a34a',
    warning: '#d97706',
  };
}

function buildStaticMermaidConfig(themeMode: RenderThemeMode): Record<string, unknown> {
  const palette = getStaticThemePalette(themeMode);
  const darkMode = themeMode === 'dark';

  return {
    startOnLoad: true,
    theme: 'base',
    securityLevel: 'loose',
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
    themeVariables: {
      darkMode,
      background: palette.background,
      textColor: palette.foreground,
      primaryColor: palette.codeBackground,
      primaryTextColor: palette.foreground,
      primaryBorderColor: palette.panelBorder,
      secondaryColor: palette.blockQuoteBackground,
      secondaryTextColor: palette.foreground,
      secondaryBorderColor: palette.panelBorder,
      tertiaryColor: palette.background,
      tertiaryTextColor: palette.foreground,
      tertiaryBorderColor: palette.panelBorder,
      lineColor: palette.panelBorder,
      defaultLinkColor: palette.panelBorder,
      edgeLabelBackground: palette.background,
      clusterBkg: palette.blockQuoteBackground,
      clusterBorder: palette.panelBorder,
      nodeBkg: palette.codeBackground,
      mainBkg: palette.codeBackground,
      nodeTextColor: palette.foreground,
      nodeBorder: palette.panelBorder,
      actorBkg: palette.codeBackground,
      actorTextColor: palette.foreground,
      actorBorder: palette.panelBorder,
      actorLineColor: palette.panelBorder,
      signalColor: palette.panelBorder,
      signalTextColor: palette.foreground,
      labelBoxBkgColor: palette.background,
      labelBoxBorderColor: palette.panelBorder,
      labelTextColor: palette.foreground,
      loopTextColor: palette.foreground,
      noteBkgColor: palette.blockQuoteBackground,
      noteTextColor: palette.foreground,
      noteBorderColor: palette.panelBorder,
      activationBkgColor: palette.inactiveSelectionBackground,
      activationBorderColor: palette.panelBorder,
      sequenceNumberColor: palette.description,
      classText: palette.foreground,
      relationColor: palette.panelBorder,
      relationLabelBackground: palette.background,
      relationLabelColor: palette.foreground,
      sectionBkgColor: palette.blockQuoteBackground,
      sectionBkgColor2: palette.codeBackground,
      altSectionBkgColor: palette.background,
      gridColor: palette.separator,
      taskBorderColor: palette.panelBorder,
      taskBkgColor: palette.inactiveSelectionBackground,
      taskTextColor: palette.foreground,
      taskTextDarkColor: palette.foreground,
      taskTextLightColor: palette.foreground,
      taskTextOutsideColor: palette.foreground,
      taskTextClickableColor: palette.link,
      activeTaskBorderColor: palette.link,
      activeTaskBkgColor: palette.codeBackground,
      doneTaskBorderColor: palette.panelBorder,
      doneTaskBkgColor: palette.description,
      critBorderColor: palette.error,
      critBkgColor: palette.warning,
      todayLineColor: palette.link,
      fillType0: palette.codeBackground,
      fillType1: palette.blockQuoteBackground,
      fillType2: palette.background,
      fillType3: palette.inactiveSelectionBackground,
      fillType4: palette.blockQuoteBackground,
      fillType5: palette.background,
      fillType6: palette.link,
      fillType7: palette.success,
      pie1: palette.link,
      pie2: palette.codeBackground,
      pie3: palette.blockQuoteBackground,
      pie4: palette.panelBorder,
      pie5: palette.description,
      pie6: palette.background,
      pie7: palette.link,
      pie8: palette.codeBackground,
      pie9: palette.blockQuoteBackground,
      pieTitleTextColor: palette.foreground,
      pieSectionTextColor: palette.foreground,
      ganttTaskBkgColor: palette.link,
      ganttTaskTextColor: palette.foreground,
      ganttTaskBorderColor: palette.panelBorder,
      ganttActiveTaskBkgColor: palette.blockQuoteBackground,
      ganttActiveTaskBorderColor: palette.link,
      ganttActiveTaskTextColor: palette.foreground,
      ganttDoneTaskBkgColor: palette.description,
      ganttDoneTaskBorderColor: palette.panelBorder,
      ganttDoneTaskTextColor: palette.foreground,
    },
  };
}

function getNonceAttr(nonce?: string): string {
  return nonce ? ` nonce="${nonce}"` : '';
}

function getBundledMermaidPathCandidates(): string[] {
  return [
    path.join(__dirname, 'mermaid', 'mermaid.min.js'),
    path.join(__dirname, '..', '..', 'out', 'mermaid', 'mermaid.min.js'),
    path.join(__dirname, '..', 'node_modules', 'mermaid', 'dist', 'mermaid.min.js'),
    path.join(__dirname, '..', '..', 'node_modules', 'mermaid', 'dist', 'mermaid.min.js'),
  ];
}

function getPinnedMermaidCdnUrl(): string {
  try {
    const extensionPackageJsonPath = path.join(__dirname, '..', 'package.json');
    const extensionPackage = JSON.parse(fs.readFileSync(extensionPackageJsonPath, 'utf-8')) as {
      dependencies?: Record<string, string>;
    };
    const rawVersion = extensionPackage.dependencies?.mermaid ?? '';
    const normalizedVersion = rawVersion.replace(/^[^\d]*/, '');
    if (normalizedVersion) {
      return `https://cdn.jsdelivr.net/npm/mermaid@${normalizedVersion}/dist/mermaid.min.js`;
    }
  } catch {
    // Fall back to a pinned known-good version if package metadata is unavailable.
  }

  return 'https://cdn.jsdelivr.net/npm/mermaid@12.4.0/dist/mermaid.min.js';
}

let cachedBundledMermaidScript: string | null | undefined;

function getBundledMermaidScript(): string | null {
  if (cachedBundledMermaidScript !== undefined) {
    return cachedBundledMermaidScript;
  }

  try {
    for (const mermaidPath of getBundledMermaidPathCandidates()) {
      if (fs.existsSync(mermaidPath)) {
        cachedBundledMermaidScript = fs.readFileSync(mermaidPath, 'utf-8');
        return cachedBundledMermaidScript;
      }
    }
  } catch {
    // Fall back to the pinned CDN below.
  }

  cachedBundledMermaidScript = null;
  return null;
}

function getBundledKatexCssPath(): string | null {
  const candidates = [
    path.join(__dirname, 'katex', 'katex.min.css'),
    path.join(__dirname, '..', '..', 'out', 'katex', 'katex.min.css'),
    path.join(__dirname, '..', 'node_modules', 'katex', 'dist', 'katex.min.css'),
    path.join(__dirname, '..', '..', 'node_modules', 'katex', 'dist', 'katex.min.css'),
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  return null;
}

function getBundledKatexCssHref(): string | null {
  const cssPath = getBundledKatexCssPath();
  return cssPath ? pathToFileURL(cssPath).href : null;
}

function getBundledKatexCssInline(): string | null {
  const cssPath = getBundledKatexCssPath();
  if (!cssPath) {
    return null;
  }
  try {
    return fs.readFileSync(cssPath, 'utf-8');
  } catch {
    return null;
  }
}

function getBaseHrefUrl(baseDir: string): string {
  const normalized = baseDir.endsWith(path.sep) ? baseDir : `${baseDir}${path.sep}`;
  try {
    return pathToFileURL(normalized).href;
  } catch {
    return `file://${baseDir}/`;
  }
}

export function getMermaidScriptTag(scriptNonce?: string, scriptUrl?: string): string {
  const nonceAttr = getNonceAttr(scriptNonce);
  if (scriptUrl) {
    return `<script src="${escapeHtml(scriptUrl)}"${nonceAttr}></script>`;
  }

  const mermaidScript = getBundledMermaidScript();
  return mermaidScript
    ? `<script${nonceAttr}>${mermaidScript}</script>`
    : `<script src="${getPinnedMermaidCdnUrl()}"${nonceAttr}></script>`;
}


// Convert Markdown to HTML with styling
export function markdownToHtml(
  content: string,
  baseDir: string,
  customStyles?: string[],
  isPreview: boolean = false,
  htmlOptions?: MarkdownHtmlOptions
): string {
  const renderTarget = htmlOptions?.renderTarget ?? (isPreview ? 'preview' : 'pdf');
  const themeMode = htmlOptions?.themeMode ?? 'light';
  const contentWidth = htmlOptions?.contentWidth ?? (isPreview ? 'fluid' : 'readable');

  // Strip YAML frontmatter (preserving line offsets in preview for accurate scroll sync).
  let processedContent = stripYamlFrontmatter(content, isPreview);

  // Convert explicit pagebreak comments into printable page break markers.
  processedContent = processedContent.replace(
    /<!--\s*page-?break\s*-->/gi,
    '<div class="mdx-page-break"></div>'
  );

  // Process mermaid code blocks
  processedContent = processedContent.replace(
    /```mermaid\n([\s\S]*?)```/g,
    (_match, mermaidCode: string) => {
      const source = mermaidCode.trim();
      const encodedSource = encodeHtmlDataValue(source);
      return `<div class="mermaid" data-mdx-mermaid="true" data-mdx-mermaid-source="${escapeHtml(encodedSource)}">${escapeHtml(source)}</div>`;
    }
  );

  const plantUmlServerUrl = htmlOptions?.plantUmlServerUrl ?? 'https://www.plantuml.com/plantuml';

  // Process PlantUML blocks - convert to image using PlantUML server or fall back to source blocks.
  processedContent = processedContent.replace(
    /@startuml\n?([\s\S]*?)@enduml/g,
    (_match, umlCode: string) => {
      const plantUmlSource = `@startuml\n${umlCode.trim()}\n@enduml`;
      const plantUmlSvgUrl = buildPlantUmlSvgUrl(plantUmlSource, plantUmlServerUrl);
      if (!plantUmlSvgUrl) {
        return `<pre><code class="language-plantuml">${escapeHtml(plantUmlSource)}</code></pre>`;
      }
      return `<img src="${escapeHtml(plantUmlSvgUrl)}" alt="PlantUML Diagram" />`;
    }
  );

  const allowRawHtml = htmlOptions?.allowRawHtml ?? true;
  const scriptNonceAttr = getNonceAttr(htmlOptions?.scriptNonce);
  const styleNonceAttr = getNonceAttr(htmlOptions?.styleNonce);
  const trustedStore = !allowRawHtml ? createTrustedHtmlStore() : undefined;
  const parser = createMarkdownParser(true, renderTarget, trustedStore);
  let htmlContent = parser.render(processedContent);
  if (!allowRawHtml && trustedStore) {
    htmlContent = trustedStore.restore(sanitizeRawHtml(htmlContent));
  }

  // Load local Mermaid bundle when available to avoid CDN dependency.
  const mermaidScriptTag = getMermaidScriptTag(
    htmlOptions?.scriptNonce,
    htmlOptions?.mermaidScriptUrl
  );

  // Load custom CSS files
  let customCss = '';
  if (customStyles && customStyles.length > 0) {
    for (const stylePath of customStyles) {
      try {
        const fullPath = path.isAbsolute(stylePath) ? stylePath : path.join(baseDir, stylePath);
        if (fs.existsSync(fullPath)) {
          customCss += fs.readFileSync(fullPath, 'utf-8') + '\n';
        }
      } catch {
        // Skip if file can't be read
      }
    }
  }

  // Define CSS variables based on mode
  let cssVariables: string;
  if (!isPreview) {
    const palette = getStaticThemePalette(themeMode);
    cssVariables = `
    :root {
      --vscode-foreground: ${palette.foreground};
      --vscode-editor-background: ${palette.background};
      --vscode-textBlockQuote-background: ${palette.blockQuoteBackground};
      --vscode-textCodeBlock-background: ${palette.codeBackground};
      --vscode-textLink-foreground: ${palette.link};
      --vscode-textSeparator-foreground: ${palette.separator};
      --vscode-panel-border: ${palette.panelBorder};
      --vscode-descriptionForeground: ${palette.description};
      --vscode-editor-inactiveSelectionBackground: ${palette.inactiveSelectionBackground};
      --vscode-errorForeground: ${palette.error};
      --vscode-testing-iconPassed: ${palette.success};
      --vscode-testing-iconQueued: ${palette.warning};
    }`;
  } else {
    // For Preview, we rely on VS Code's injected variables
    cssVariables = `
    :root {
      --vscode-foreground: var(--vscode-editor-foreground);
      --vscode-editor-background: var(--vscode-editor-background);
      --vscode-textBlockQuote-background: var(--vscode-textBlockQuote-background, rgba(127, 127, 127, 0.1));
      --vscode-textCodeBlock-background: var(--vscode-textCodeBlock-background, rgba(127, 127, 127, 0.1));
      --vscode-textLink-foreground: var(--vscode-textLink-foreground);
      --vscode-textSeparator-foreground: var(--vscode-textSeparator-foreground, #888);
    }`;
  }

  // Mermaid initialization
  let mermaidInit: string;
  if (isPreview) {
    // Dynamic theme detection for preview
    mermaidInit = `
    <script${scriptNonceAttr}>
      const MERMAID_SELECTOR = '.mermaid[data-mdx-mermaid="true"]';
      let renderVersion = 0;
      let rerenderTimer = null;

      const decodeMermaidSource = (value) => {
        if (!value) {
          return '';
        }

        try {
          return decodeURIComponent(
            Array.prototype.map
              .call(atob(value), (char) => '%' + char.charCodeAt(0).toString(16).padStart(2, '0'))
              .join('')
          );
        } catch (_error) {
          return '';
        }
      };

      const readThemeVar = (name, fallback) => {
        const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
        return value || fallback;
      };

      const parseRgbColor = (value) => {
        const normalized = value.trim().toLowerCase();
        const hexMatch = normalized.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
        if (hexMatch) {
          const hex = hexMatch[1];
          if (hex.length === 3) {
            return {
              r: parseInt(hex[0] + hex[0], 16),
              g: parseInt(hex[1] + hex[1], 16),
              b: parseInt(hex[2] + hex[2], 16),
            };
          }
          return {
            r: parseInt(hex.slice(0, 2), 16),
            g: parseInt(hex.slice(2, 4), 16),
            b: parseInt(hex.slice(4, 6), 16),
          };
        }

        const rgbMatch = normalized.match(
          /^rgba?\\(\\s*(\\d+(?:\\.\\d+)?)\\s*,\\s*(\\d+(?:\\.\\d+)?)\\s*,\\s*(\\d+(?:\\.\\d+)?)(?:\\s*,\\s*\\d+(?:\\.\\d+)?)?\\s*\\)$/
        );
        if (rgbMatch) {
          return {
            r: Number(rgbMatch[1]),
            g: Number(rgbMatch[2]),
            b: Number(rgbMatch[3]),
          };
        }

        return null;
      };

      const isDarkColor = (value) => {
        const parsed = parseRgbColor(value);
        if (!parsed) {
          return false;
        }
        const luminance =
          (0.2126 * parsed.r + 0.7152 * parsed.g + 0.0722 * parsed.b) / 255;
        return luminance < 0.5;
      };

      const buildMermaidConfig = () => {
        const background = readThemeVar('--vscode-editor-background', '#ffffff');
        const darkMode =
          document.body.classList.contains('vscode-dark') ||
          document.body.classList.contains('vscode-high-contrast') ||
          isDarkColor(background);
        const foreground = readThemeVar(
          '--vscode-editor-foreground',
          darkMode ? '#f3f4f6' : '#1f2937'
        );
        const border = readThemeVar(
          '--vscode-panel-border',
          darkMode ? '#4b5563' : '#cbd5e1'
        );
        const muted = readThemeVar(
          '--vscode-descriptionForeground',
          darkMode ? '#cbd5e1' : '#475569'
        );
        const accent = readThemeVar(
          '--vscode-textLink-foreground',
          darkMode ? '#93c5fd' : '#2563eb'
        );
        const surface = readThemeVar(
          '--vscode-textCodeBlock-background',
          darkMode ? 'rgba(30, 41, 59, 0.92)' : '#f8fafc'
        );
        const surfaceAlt = readThemeVar(
          '--vscode-textBlockQuote-background',
          darkMode ? 'rgba(15, 23, 42, 0.9)' : '#eef2ff'
        );
        const surfaceStrong = readThemeVar(
          '--vscode-editor-inactiveSelectionBackground',
          darkMode ? '#334155' : '#dbeafe'
        );
        const danger = readThemeVar(
          '--vscode-errorForeground',
          darkMode ? '#f87171' : '#dc2626'
        );
        const success = readThemeVar(
          '--vscode-testing-iconPassed',
          darkMode ? '#4ade80' : '#16a34a'
        );
        const warning = readThemeVar(
          '--vscode-testing-iconQueued',
          darkMode ? '#fbbf24' : '#d97706'
        );
        const grid = readThemeVar(
          '--vscode-textSeparator-foreground',
          darkMode ? '#475569' : '#cbd5e1'
        );

        return {
          startOnLoad: false,
          theme: 'base',
          securityLevel: 'loose',
          fontFamily: readThemeVar(
            '--vscode-font-family',
            "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
          ),
          themeVariables: {
            darkMode,
            background,
            textColor: foreground,
            primaryColor: surface,
            primaryTextColor: foreground,
            primaryBorderColor: border,
            secondaryColor: surfaceAlt,
            secondaryTextColor: foreground,
            secondaryBorderColor: border,
            tertiaryColor: background,
            tertiaryTextColor: foreground,
            tertiaryBorderColor: border,
            lineColor: border,
            defaultLinkColor: border,
            edgeLabelBackground: background,
            clusterBkg: surfaceAlt,
            clusterBorder: border,
            nodeBkg: surface,
            mainBkg: surface,
            nodeTextColor: foreground,
            nodeBorder: border,
            actorBkg: surface,
            actorTextColor: foreground,
            actorBorder: border,
            actorLineColor: border,
            signalColor: border,
            signalTextColor: foreground,
            labelBoxBkgColor: background,
            labelBoxBorderColor: border,
            labelTextColor: foreground,
            loopTextColor: foreground,
            noteBkgColor: surfaceAlt,
            noteTextColor: foreground,
            noteBorderColor: border,
            activationBkgColor: surfaceStrong,
            activationBorderColor: border,
            sequenceNumberColor: muted,
            classText: foreground,
            relationColor: border,
            relationLabelBackground: background,
            relationLabelColor: foreground,
            sectionBkgColor: surfaceAlt,
            sectionBkgColor2: surface,
            altSectionBkgColor: background,
            gridColor: grid,
            taskBorderColor: border,
            taskBkgColor: surfaceStrong,
            taskTextColor: foreground,
            taskTextDarkColor: foreground,
            taskTextLightColor: foreground,
            taskTextOutsideColor: foreground,
            taskTextClickableColor: accent,
            activeTaskBorderColor: accent,
            activeTaskBkgColor: surface,
            doneTaskBorderColor: border,
            doneTaskBkgColor: muted,
            critBorderColor: danger,
            critBkgColor: warning,
            todayLineColor: accent,
            fillType0: surface,
            fillType1: surfaceAlt,
            fillType2: background,
            fillType3: surfaceStrong,
            fillType4: surfaceAlt,
            fillType5: background,
            fillType6: accent,
            fillType7: success,
            pie1: accent,
            pie2: surface,
            pie3: surfaceAlt,
            pie4: border,
            pie5: muted,
            pie6: background,
            pie7: accent,
            pie8: surface,
            pie9: surfaceAlt,
            pieTitleTextColor: foreground,
            pieSectionTextColor: foreground,
            ganttTaskBkgColor: accent,
            ganttTaskTextColor: foreground,
            ganttTaskBorderColor: border,
            ganttActiveTaskBkgColor: surfaceAlt,
            ganttActiveTaskBorderColor: accent,
            ganttActiveTaskTextColor: foreground,
            ganttDoneTaskBkgColor: muted,
            ganttDoneTaskBorderColor: border,
            ganttDoneTaskTextColor: foreground,
            cScale0: surface,
            cScale1: surfaceAlt,
            cScale2: background,
            cScale3: accent,
            cScale4: border,
            cScale5: muted,
            cScale6: surface,
            cScale7: surfaceAlt,
            cScale8: background,
            cScale9: accent,
            cScale10: border,
            cScale11: muted,
          },
        };
      };

      const escapeMermaidSource = (value) =>
        value
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;');

      const renderMermaid = async () => {
        const blocks = Array.from(document.querySelectorAll(MERMAID_SELECTOR));
        if (!blocks.length || typeof mermaid === 'undefined') {
          return;
        }

        const currentVersion = ++renderVersion;
        mermaid.initialize(buildMermaidConfig());

        for (let index = 0; index < blocks.length; index++) {
          const block = blocks[index];
          const encodedSource =
            block.getAttribute('data-mdx-mermaid-source') ?? block.dataset.mdxMermaidSource ?? '';
          const source =
            decodeMermaidSource(encodedSource) || block.dataset.mermaidSource || block.textContent || '';
          block.dataset.mermaidSource = source;
          block.removeAttribute('data-processed');

          try {
            const renderId = 'mdx-mermaid-' + currentVersion + '-' + index;
            const result = await mermaid.render(renderId, source);
            if (currentVersion !== renderVersion) {
              return;
            }
            block.innerHTML = result.svg;
            if (typeof result.bindFunctions === 'function') {
              result.bindFunctions(block);
            }
          } catch (_error) {
            block.innerHTML = '<code>' + escapeMermaidSource(source) + '</code>';
          }
        }
      };

      const copyTextToClipboard = async (value) => {
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          await navigator.clipboard.writeText(value);
          return;
        }

        const textArea = document.createElement('textarea');
        textArea.value = value;
        textArea.setAttribute('readonly', '');
        textArea.style.position = 'fixed';
        textArea.style.opacity = '0';
        document.body.appendChild(textArea);
        textArea.select();
        document.execCommand('copy');
        document.body.removeChild(textArea);
      };

      const initCopyButtons = () => {
        const buttons = Array.from(document.querySelectorAll('.mdx-copy-button'));
        for (const button of buttons) {
          if (button.dataset.bound === 'true') {
            continue;
          }
          button.dataset.bound = 'true';

          button.addEventListener('click', async () => {
            const codeBlock = button.closest('.mdx-code-block');
            const code = codeBlock ? codeBlock.querySelector('pre > code') : null;
            const text = code ? code.textContent ?? '' : '';
            if (!text) {
              return;
            }

            try {
              await copyTextToClipboard(text);
              const defaultTitle = 'Copy code block';
              button.classList.add('copied');
              button.setAttribute('aria-label', 'Copied');
              button.setAttribute('title', 'Copied');
              window.setTimeout(() => {
                button.classList.remove('copied');
                button.setAttribute('aria-label', defaultTitle);
                button.setAttribute('title', defaultTitle);
              }, 1200);
            } catch {
              button.setAttribute('title', 'Copy failed');
            }
          });
        }
      };

      const scheduleMermaidRender = () => {
        clearTimeout(rerenderTimer);
        rerenderTimer = setTimeout(() => {
          void renderMermaid();
        }, 60);
      };

      const initThemeObserver = () => {
        if (!document.body) {
          return;
        }
        const themeObserver = new MutationObserver((mutations) => {
          if (
            mutations.some(
              (mutation) =>
                mutation.attributeName === 'class' || mutation.attributeName === 'data-vscode-theme-kind'
            )
          ) {
            scheduleMermaidRender();
          }
        });

        themeObserver.observe(document.body, {
          attributes: true,
          attributeFilter: ['class', 'data-vscode-theme-kind'],
        });
      };

      const startPreview = () => {
        initCopyButtons();
        initThemeObserver();
        scheduleMermaidRender();
      };

      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', startPreview, { once: true });
      } else {
        startPreview();
      }

      const vscodeApi = typeof acquireVsCodeApi === 'function' ? acquireVsCodeApi() : null;
      let ignoreScrollUntil = 0;
      let scrollPostTimer = null;

      const getSourceLineElements = () =>
        Array.from(document.querySelectorAll('[data-source-line]'))
          .map((el) => ({
            el,
            line: Number(el.getAttribute('data-source-line')),
          }))
          .filter((item) => Number.isFinite(item.line))
          .sort((a, b) => a.line - b.line);

      const scrollToSourceLine = (targetLine) => {
        const items = getSourceLineElements();
        if (!items.length || !Number.isFinite(targetLine)) {
          return;
        }

        let prev = items[0];
        let next = null;
        for (const item of items) {
          if (item.line <= targetLine) {
            prev = item;
          } else {
            next = item;
            break;
          }
        }

        const prevTop = prev.el.getBoundingClientRect().top + window.scrollY;
        let targetY = prevTop;
        if (next && next.line > prev.line) {
          const nextTop = next.el.getBoundingClientRect().top + window.scrollY;
          const progress = (targetLine - prev.line) / (next.line - prev.line);
          targetY = prevTop + (nextTop - prevTop) * Math.max(0, Math.min(1, progress));
        }

        ignoreScrollUntil = Date.now() + 250;
        window.scrollTo({ top: Math.max(0, Math.round(targetY - 12)), behavior: 'auto' });
      };

      const computeTopVisibleLine = () => {
        const items = getSourceLineElements();
        if (!items.length) {
          return null;
        }
        const scrollTop = window.scrollY + 16;
        let current = items[0];
        for (const item of items) {
          const top = item.el.getBoundingClientRect().top + window.scrollY;
          if (top <= scrollTop) {
            current = item;
          } else {
            break;
          }
        }
        return current.line;
      };

      window.addEventListener('message', (event) => {
        const message = event?.data;
        if (message && message.type === 'scrollToLine' && typeof message.line === 'number') {
          scrollToSourceLine(message.line);
        }
      });

      if (vscodeApi?.postMessage) {
        window.addEventListener(
          'scroll',
          () => {
            if (Date.now() < ignoreScrollUntil) {
              return;
            }
            if (scrollPostTimer) {
              clearTimeout(scrollPostTimer);
            }
            scrollPostTimer = setTimeout(() => {
              scrollPostTimer = null;
              const line = computeTopVisibleLine();
              if (line !== null) {
                vscodeApi.postMessage({ type: 'previewScrolled', line });
              }
            }, 80);
          },
          { passive: true }
        );
      }

      document.addEventListener('click', (event) => {
        const anchor = event.target instanceof Element ? event.target.closest('a[href]') : null;
        if (!anchor) {
          return;
        }
        const href = anchor.getAttribute('href') ?? '';
        if (!href) {
          return;
        }
        if (href.startsWith('#')) {
          const targetId = decodeURIComponent(href.slice(1));
          const targetEl = document.getElementById(targetId);
          if (targetEl) {
            event.preventDefault();
            targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
          return;
        }
        if (vscodeApi?.postMessage) {
          event.preventDefault();
          vscodeApi.postMessage({ type: 'openLink', href });
        }
      });
    </script>`;
  } else {
    const exportMermaidConfig = JSON.stringify(buildStaticMermaidConfig(themeMode));
    mermaidInit = `<script${scriptNonceAttr}>mermaid.initialize(${exportMermaidConfig});</script>`;
  }

  const wrapCodeBlocks = isPreview
    ? htmlOptions?.wrapCodeBlocks ?? false
    : htmlOptions?.wrapCodeBlocks ?? true;

  const preExtraStyle = isPreview
    ? 'overflow-x: auto;'
    : wrapCodeBlocks
      ? 'white-space: pre-wrap; overflow-wrap: anywhere; word-break: break-word;'
      : 'white-space: pre; overflow-wrap: normal; word-break: normal;';

  // Create full HTML document with styling
  const baseHrefUrl = getBaseHrefUrl(baseDir);
  const katexCssHref =
    htmlOptions?.katexCssUrl ??
    getBundledKatexCssHref() ??
    'https://cdn.jsdelivr.net/npm/katex@0.19.1/dist/katex.min.css';

  const katexCssTag = htmlOptions?.inlineKatexCss
    ? (() => {
        const inlineCss = getBundledKatexCssInline();
        return inlineCss
          ? `<style${styleNonceAttr}>${inlineCss}</style>`
          : `<link rel="stylesheet" href="${escapeHtml(katexCssHref)}">`;
      })()
    : `<link rel="stylesheet" href="${escapeHtml(katexCssHref)}">`;

  const hljsThemeCss = !isPreview
    ? themeMode === 'dark'
      ? `
    .hljs-comment, .hljs-quote { color: #94a3b8; font-style: italic; }
    .hljs-keyword, .hljs-selector-tag, .hljs-subst { color: #c084fc; }
    .hljs-number, .hljs-literal, .hljs-variable, .hljs-template-variable { color: #fb923c; }
    .hljs-string, .hljs-doctag { color: #86efac; }
    .hljs-title, .hljs-section, .hljs-selector-id { color: #60a5fa; }
    .hljs-type, .hljs-class .hljs-title, .hljs-built_in { color: #fbbf24; }
    .hljs-attr, .hljs-attribute, .hljs-name { color: #7dd3fc; }
    .hljs-meta, .hljs-symbol, .hljs-bullet, .hljs-link { color: #f472b6; }
    .hljs-addition { color: #4ade80; background-color: rgba(34, 197, 94, 0.14); }
    .hljs-deletion { color: #f87171; background-color: rgba(239, 68, 68, 0.14); }`
      : `
    .hljs-comment, .hljs-quote { color: #64748b; font-style: italic; }
    .hljs-keyword, .hljs-selector-tag, .hljs-subst { color: #7c3aed; }
    .hljs-number, .hljs-literal, .hljs-variable, .hljs-template-variable { color: #c2410c; }
    .hljs-string, .hljs-doctag { color: #15803d; }
    .hljs-title, .hljs-section, .hljs-selector-id { color: #1d4ed8; }
    .hljs-type, .hljs-class .hljs-title, .hljs-built_in { color: #b45309; }
    .hljs-attr, .hljs-attribute, .hljs-name { color: #0369a1; }
    .hljs-meta, .hljs-symbol, .hljs-bullet, .hljs-link { color: #be185d; }
    .hljs-addition { color: #15803d; background-color: rgba(22, 163, 74, 0.12); }
    .hljs-deletion { color: #b91c1c; background-color: rgba(220, 38, 38, 0.12); }`
    : `
    .hljs-comment, .hljs-quote { color: #64748b; font-style: italic; }
    .hljs-keyword, .hljs-selector-tag, .hljs-subst { color: #7c3aed; }
    .hljs-number, .hljs-literal, .hljs-variable, .hljs-template-variable { color: #c2410c; }
    .hljs-string, .hljs-doctag { color: #15803d; }
    .hljs-title, .hljs-section, .hljs-selector-id { color: #1d4ed8; }
    .hljs-type, .hljs-class .hljs-title, .hljs-built_in { color: #b45309; }
    .hljs-attr, .hljs-attribute, .hljs-name { color: #0369a1; }
    .hljs-meta, .hljs-symbol, .hljs-bullet, .hljs-link { color: #be185d; }
    .hljs-addition { color: #15803d; background-color: rgba(22, 163, 74, 0.12); }
    .hljs-deletion { color: #b91c1c; background-color: rgba(220, 38, 38, 0.12); }
    body.vscode-dark .hljs-comment, body.vscode-dark .hljs-quote,
    body.vscode-high-contrast .hljs-comment, body.vscode-high-contrast .hljs-quote { color: #94a3b8; }
    body.vscode-dark .hljs-keyword, body.vscode-dark .hljs-selector-tag, body.vscode-dark .hljs-subst,
    body.vscode-high-contrast .hljs-keyword, body.vscode-high-contrast .hljs-selector-tag { color: #c084fc; }
    body.vscode-dark .hljs-number, body.vscode-dark .hljs-literal, body.vscode-dark .hljs-variable,
    body.vscode-high-contrast .hljs-number, body.vscode-high-contrast .hljs-literal { color: #fb923c; }
    body.vscode-dark .hljs-string, body.vscode-dark .hljs-doctag,
    body.vscode-high-contrast .hljs-string { color: #86efac; }
    body.vscode-dark .hljs-title, body.vscode-dark .hljs-section,
    body.vscode-high-contrast .hljs-title { color: #60a5fa; }
    body.vscode-dark .hljs-type, body.vscode-dark .hljs-built_in,
    body.vscode-high-contrast .hljs-type, body.vscode-high-contrast .hljs-built_in { color: #fbbf24; }
    body.vscode-dark .hljs-attr, body.vscode-dark .hljs-attribute, body.vscode-dark .hljs-name,
    body.vscode-high-contrast .hljs-attr { color: #7dd3fc; }
    body.vscode-dark .hljs-meta, body.vscode-dark .hljs-symbol, body.vscode-dark .hljs-bullet,
    body.vscode-high-contrast .hljs-meta { color: #f472b6; }
    body.vscode-dark .hljs-addition { color: #4ade80; background-color: rgba(34, 197, 94, 0.14); }
    body.vscode-dark .hljs-deletion { color: #f87171; background-color: rgba(239, 68, 68, 0.14); }`;

  const fullHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <base href="${escapeHtml(baseHrefUrl)}">
  <style${styleNonceAttr}>
    ${cssVariables}
    body {
      font-family: var(--vscode-font-family, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif);
      line-height: 1.6;
      color: var(--vscode-foreground);
      background-color: var(--vscode-editor-background);
      max-width: ${contentWidth === 'fluid' ? 'none' : '800px'};
      margin: 0 auto;
      padding: 20px;
    }
    h1, h2, h3, h4, h5, h6 {
      margin-top: 1.5em;
      margin-bottom: 0.5em;
      font-weight: 600;
      color: var(--vscode-foreground);
    }
    h1 { font-size: 2em; border-bottom: 2px solid var(--vscode-textSeparator-foreground); padding-bottom: 0.3em; }
    h2 { font-size: 1.5em; border-bottom: 1px solid var(--vscode-textSeparator-foreground); padding-bottom: 0.3em; }
    h3 { font-size: 1.25em; }
    p { margin: 1em 0; }
    code {
      background-color: var(--vscode-textCodeBlock-background);
      padding: 0.2em 0.4em;
      border-radius: 3px;
      font-family: var(--vscode-editor-font-family, 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace);
      font-size: 0.9em;
    }
    pre {
      background-color: var(--vscode-textCodeBlock-background);
      padding: 1em;
      border-radius: 5px;
      ${preExtraStyle}
    }
    .mdx-code-block {
      margin: 1em 0;
      border: 1px solid color-mix(in srgb, var(--vscode-textSeparator-foreground) 45%, transparent);
      border-radius: 10px;
      background-color: color-mix(in srgb, var(--vscode-editor-background) 88%, var(--vscode-textCodeBlock-background) 12%);
      overflow: hidden;
    }
    .mdx-code-toolbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 0.55em 0.75em 0.25em;
      font-size: 0.78em;
      color: color-mix(in srgb, var(--vscode-foreground) 72%, transparent);
      text-transform: lowercase;
      letter-spacing: 0.08em;
    }
    .mdx-code-language {
      min-height: 1em;
      font-family: var(--vscode-editor-font-family, 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace);
    }
    .mdx-code-toolbar-spacer {
      display: inline-flex;
      width: 28px;
      height: 28px;
      flex: 0 0 28px;
    }
    .mdx-copy-button {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 28px;
      height: 28px;
      padding: 0;
      border: 1px solid color-mix(in srgb, var(--vscode-textSeparator-foreground) 45%, transparent);
      border-radius: 7px;
      background: transparent;
      color: color-mix(in srgb, var(--vscode-foreground) 76%, transparent);
      cursor: pointer;
      transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease;
    }
    .mdx-copy-button:hover {
      background-color: color-mix(in srgb, var(--vscode-textCodeBlock-background) 70%, transparent);
      border-color: color-mix(in srgb, var(--vscode-textSeparator-foreground) 75%, transparent);
      color: var(--vscode-foreground);
    }
    .mdx-copy-button.copied {
      color: #22c55e;
      border-color: color-mix(in srgb, #22c55e 75%, transparent);
    }
    .mdx-copy-button svg {
      width: 15px;
      height: 15px;
      fill: currentColor;
    }
    .mdx-code-block pre {
      margin: 0;
      border-radius: 0;
      background: transparent;
      padding-top: 0.5em;
    }
    pre code {
      background: none;
      padding: 0;
    }
    .mermaid[data-mdx-mermaid="true"] {
      background: none;
      padding: 0;
      text-align: center;
    }
    .mermaid svg {
      max-width: 100%;
      height: auto;
      background: transparent !important;
      font-family: var(--vscode-font-family, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif) !important;
    }
    .mermaid svg text,
    .mermaid svg tspan,
    .mermaid svg .label,
    .mermaid svg .labelText,
    .mermaid svg .messageText,
    .mermaid svg .loopText,
    .mermaid svg .noteText {
      fill: var(--vscode-foreground) !important;
    }
    .mermaid svg .edgeLabel rect,
    .mermaid svg .labelBox,
    .mermaid svg .labelBkg {
      fill: var(--vscode-editor-background) !important;
      opacity: 1 !important;
    }
    .mermaid svg .actor,
    .mermaid svg .actor-man circle,
    .mermaid svg .actor-man line,
    .mermaid svg .labelBox,
    .mermaid svg .note,
    .mermaid svg .activation0,
    .mermaid svg .activation1,
    .mermaid svg .activation2 {
      fill: var(--vscode-textCodeBlock-background) !important;
      stroke: var(--vscode-panel-border, var(--vscode-textSeparator-foreground)) !important;
    }
    .mermaid svg .actor-line,
    .mermaid svg .messageLine0,
    .mermaid svg .messageLine1,
    .mermaid svg .loopLine,
    .mermaid svg .divider,
    .mermaid svg .relation,
    .mermaid svg .edge-pattern-solid,
    .mermaid svg .edge-pattern-dashed,
    .mermaid svg .edge-thickness-normal,
    .mermaid svg .edge-thickness-thick,
    .mermaid svg .flowchart-link {
      stroke: var(--vscode-panel-border, var(--vscode-textSeparator-foreground)) !important;
      fill: none !important;
    }
    .mermaid svg .arrowheadPath,
    .mermaid svg #arrowhead path,
    .mermaid svg #crosshead path,
    .mermaid svg #filled-head path,
    .mermaid svg #sequencenumber path,
    .mermaid svg marker path {
      fill: var(--vscode-panel-border, var(--vscode-textSeparator-foreground)) !important;
      stroke: var(--vscode-panel-border, var(--vscode-textSeparator-foreground)) !important;
    }
    .mermaid svg .node rect,
    .mermaid svg .node circle,
    .mermaid svg .node ellipse,
    .mermaid svg .node polygon,
    .mermaid svg .node path,
    .mermaid svg g.classGroup rect,
    .mermaid svg g.classGroup line {
      fill: var(--vscode-textCodeBlock-background) !important;
      stroke: var(--vscode-panel-border, var(--vscode-textSeparator-foreground)) !important;
    }
    .mermaid svg .grid .tick line,
    .mermaid svg .grid path {
      stroke: var(--vscode-textSeparator-foreground, #888) !important;
    }
    .mermaid svg .grid text,
    .mermaid svg .taskText,
    .mermaid svg .taskText0,
    .mermaid svg .taskText1,
    .mermaid svg .taskText2,
    .mermaid svg .taskText3,
    .mermaid svg .taskTextOutside,
    .mermaid svg .taskTextOutsideLeft,
    .mermaid svg .taskTextOutsideRight,
    .mermaid svg .sectionTitle text,
    .mermaid svg .classTitle {
      fill: var(--vscode-foreground) !important;
      stroke: none !important;
    }
    .mermaid svg .section0,
    .mermaid svg .section1,
    .mermaid svg .section2,
    .mermaid svg .section3 {
      fill: color-mix(
        in srgb,
        var(--vscode-editor-background) 82%,
        var(--vscode-textCodeBlock-background) 18%
      ) !important;
    }
    .mermaid svg .task,
    .mermaid svg .task0,
    .mermaid svg .task1,
    .mermaid svg .task2,
    .mermaid svg .task3,
    .mermaid svg .active0,
    .mermaid svg .active1,
    .mermaid svg .active2,
    .mermaid svg .active3 {
      fill: var(--vscode-textCodeBlock-background) !important;
      stroke: var(--vscode-panel-border, var(--vscode-textSeparator-foreground)) !important;
    }
    .mermaid svg .done0,
    .mermaid svg .done1,
    .mermaid svg .done2,
    .mermaid svg .done3 {
      fill: color-mix(
        in srgb,
        var(--vscode-editor-background) 60%,
        var(--vscode-textSeparator-foreground) 40%
      ) !important;
      stroke: var(--vscode-textSeparator-foreground, #888) !important;
    }
    .mermaid svg .crit0,
    .mermaid svg .crit1,
    .mermaid svg .crit2,
    .mermaid svg .crit3 {
      fill: color-mix(
        in srgb,
        var(--vscode-errorForeground, #dc2626) 20%,
        var(--vscode-editor-background) 80%
      ) !important;
      stroke: var(--vscode-errorForeground, #dc2626) !important;
    }
    .mermaid svg .today {
      stroke: var(--vscode-textLink-foreground, #2563eb) !important;
    }
    blockquote {
      border-left: 4px solid var(--vscode-textSeparator-foreground);
      margin: 1em 0;
      padding: 0.5em 1em;
      color: var(--vscode-foreground);
      background-color: var(--vscode-textBlockQuote-background);
    }
    table {
      border-collapse: collapse;
      width: 100%;
      margin: 1em 0;
    }
    th, td {
      border: 1px solid var(--vscode-textSeparator-foreground);
      padding: 8px 12px;
      text-align: left;
    }
    th {
      background-color: var(--vscode-textCodeBlock-background);
      font-weight: 600;
    }
    tr:nth-child(even) {
      background-color: var(--vscode-textBlockQuote-background);
    }
    img {
      max-width: 100%;
      height: auto;
    }
    a {
      color: var(--vscode-textLink-foreground);
      text-decoration: none;
    }
    a:hover {
      text-decoration: underline;
    }
    ul, ol {
      padding-left: 2em;
    }
    li {
      margin: 0.3em 0;
    }
    hr {
      border: none;
      border-top: 1px solid var(--vscode-textSeparator-foreground);
      margin: 2em 0;
    }
    [align="center"] {
      text-align: center;
    }
    [align="right"] {
      text-align: right;
    }
    [align="left"] {
      text-align: left;
    }
    .mdx-image-row,
    p:has(> img),
    p:has(> a > img) {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      align-items: center;
      gap: 10px;
      margin: 1em auto;
    }
    .mdx-image-row br,
    p:has(> img) br,
    p:has(> a > img) br {
      display: none;
    }
    .mdx-image-row a,
    p:has(> img) a,
    p:has(> a > img) a {
      display: inline-flex;
      align-items: center;
    }
    .mdx-image-row img,
    p:has(> img) img,
    p:has(> a > img) img {
      display: block;
    }
    .mdx-image-row-item {
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    details {
      margin: 1em 0;
      padding: 0.75em 1em;
      border: none;
      border-radius: 8px;
      background-color: color-mix(in srgb, var(--vscode-editor-background) 92%, var(--vscode-textCodeBlock-background) 8%);
      box-shadow: none;
    }
    details > summary {
      cursor: pointer;
      font-weight: 600;
      list-style-position: outside;
    }
    details[open] > summary {
      margin-bottom: 0.75em;
    }
    .mdx-task-list {
      list-style: none;
      padding-left: 1.4em;
    }
    .mdx-task-item {
      list-style: none;
    }
    .mdx-task-checkbox {
      margin-right: 0.45em;
      vertical-align: middle;
      accent-color: var(--vscode-textLink-foreground);
    }
    .mdx-callout {
      margin: 1em 0;
      padding: 0.75em 1em;
      border-left: 4px solid var(--vscode-textLink-foreground);
      border-radius: 6px;
      background-color: var(--vscode-textBlockQuote-background);
    }
    .mdx-callout-title {
      font-weight: 700;
      font-size: 0.9em;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      margin-bottom: 0.35em;
      color: var(--vscode-textLink-foreground);
    }
    .mdx-callout p:first-of-type {
      margin-top: 0;
    }
    .mdx-callout p:last-of-type {
      margin-bottom: 0;
    }
    .mdx-callout-tip {
      border-left-color: var(--vscode-testing-iconPassed, #16a34a);
    }
    .mdx-callout-tip .mdx-callout-title {
      color: var(--vscode-testing-iconPassed, #16a34a);
    }
    .mdx-callout-important {
      border-left-color: #8b5cf6;
    }
    .mdx-callout-important .mdx-callout-title {
      color: #8b5cf6;
    }
    .mdx-callout-warning {
      border-left-color: var(--vscode-testing-iconQueued, #d97706);
    }
    .mdx-callout-warning .mdx-callout-title {
      color: var(--vscode-testing-iconQueued, #d97706);
    }
    .mdx-callout-caution {
      border-left-color: var(--vscode-errorForeground, #dc2626);
    }
    .mdx-callout-caution .mdx-callout-title {
      color: var(--vscode-errorForeground, #dc2626);
    }
    .mdx-page-break {
      page-break-before: always;
      break-before: page;
      height: 0;
      margin: 0;
      padding: 0;
    }
    ${hljsThemeCss}
    @media print {
      h1, h2, h3, h4, h5, h6 {
        page-break-after: avoid;
        break-after: avoid;
      }
      .mdx-code-block,
      .mdx-callout,
      blockquote,
      figure,
      .mermaid {
        page-break-inside: avoid;
        break-inside: avoid;
      }
      tr, img {
        page-break-inside: avoid;
        break-inside: avoid;
      }
    }
    ${customCss}
  </style>
  <!-- KaTeX for Math -->
  ${katexCssTag}
  <!-- Mermaid -->
  ${mermaidScriptTag}
  ${mermaidInit}
</head>
<body data-mdx-render-target="${renderTarget}">
${htmlContent}
</body>
</html>`;

  return fullHtml;
}
