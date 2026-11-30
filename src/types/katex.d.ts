declare module 'katex' {
  export interface KatexOptions {
    displayMode?: boolean;
    throwOnError?: boolean;
    strict?: boolean | 'ignore' | 'warn' | 'error';
  }

  export function renderToString(tex: string, options?: KatexOptions): string;

  const katex: {
    renderToString: typeof renderToString;
  };
  export default katex;
}
