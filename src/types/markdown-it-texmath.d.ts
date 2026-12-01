declare module 'markdown-it-texmath' {
  import type markdownIt from 'markdown-it';

  interface TexmathOptions {
    engine?: {
      renderToString: (tex: string, options?: { displayMode?: boolean }) => string;
    };
    delimiters?: 'dollars' | 'brackets' | 'gitlab' | 'julia' | 'kramdown';
    katexOptions?: Record<string, unknown>;
  }

  const texmath: (md: markdownIt, options?: TexmathOptions) => void;
  export default texmath;
}
