export interface DocxOptions {
  baseDir: string;
  browserExecutablePath?: string;
  plantUmlServerUrl?: string;
}

export type HorizontalAlignment = 'left' | 'center' | 'right';

export interface DiagramImage {
  data: Buffer;
  width: number;
  height: number;
}

export interface MarkdownListItem {
  text: string;
  level: number;
  ordered: boolean;
  checked?: boolean;
}

export interface MarkdownBlock {
  type:
    | 'heading'
    | 'paragraph'
    | 'code'
    | 'diagram'
    | 'list'
    | 'table'
    | 'blockquote'
    | 'callout'
    | 'hr'
    | 'image';
  level?: number;
  content?: string;
  language?: string;
  calloutType?: 'note' | 'tip' | 'important' | 'warning' | 'caution';
  diagramType?: 'mermaid' | 'plantuml';
  items?: string[];
  listItems?: MarkdownListItem[];
  ordered?: boolean;
  rows?: string[][];
  src?: string;
  alt?: string;
  alignment?: HorizontalAlignment;
}

export interface InlineMarkdownSegment {
  type: 'text' | 'bold' | 'italic' | 'boldItalic' | 'strike' | 'code' | 'link' | 'image' | 'imageLink';
  text: string;
  src?: string;
  href?: string;
}
