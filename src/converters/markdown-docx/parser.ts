import { stripYamlFrontmatter } from '../markdown-converter';
import type { HorizontalAlignment, MarkdownBlock, MarkdownListItem } from './types';

function parseMarkdownTableRow(line: string): string[] {
  let normalized = line.trim();
  if (normalized.startsWith('|')) {
    normalized = normalized.slice(1);
  }
  if (normalized.endsWith('|')) {
    normalized = normalized.slice(0, -1);
  }
  return normalized.split('|').map((cell) => cell.trim());
}

function parseAlignmentAttribute(rawAttributes: string): HorizontalAlignment | undefined {
  const alignMatch = rawAttributes.match(/\balign\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
  const alignValue = (alignMatch?.[1] ?? alignMatch?.[2] ?? alignMatch?.[3] ?? '').toLowerCase();

  if (alignValue === 'left' || alignValue === 'center' || alignValue === 'right') {
    return alignValue;
  }

  return undefined;
}

function currentAlignment(stack: HorizontalAlignment[]): HorizontalAlignment | undefined {
  return stack[stack.length - 1];
}

export function parseMarkdownBlocks(content: string): MarkdownBlock[] {
  const blocks: MarkdownBlock[] = [];
  const normalizedContent = stripYamlFrontmatter(content, false);
  const lines = normalizedContent.split('\n');
  const alignmentStack: HorizontalAlignment[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmedLine = line.trim();

    const centeredContainerMatch = trimmedLine.match(/^<(div|p)\b([^>]*)>$/i);
    if (centeredContainerMatch) {
      alignmentStack.push(parseAlignmentAttribute(centeredContainerMatch[2]) ?? currentAlignment(alignmentStack) ?? 'left');
      i++;
      continue;
    }

    if (/^<center>$/i.test(trimmedLine)) {
      alignmentStack.push('center');
      i++;
      continue;
    }

    if (/^<\/(div|p|center)>$/i.test(trimmedLine)) {
      alignmentStack.pop();
      i++;
      continue;
    }

    if (/^<details\b[^>]*>$/i.test(trimmedLine) || /^<\/details>$/i.test(trimmedLine)) {
      i++;
      continue;
    }

    const summaryMatch = trimmedLine.match(/^<summary>([\s\S]*?)<\/summary>$/i);
    if (summaryMatch) {
      blocks.push({
        type: 'paragraph',
        content: `**${summaryMatch[1].trim()}**`,
        alignment: currentAlignment(alignmentStack),
      });
      i++;
      continue;
    }

    const headingMatch = line.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      blocks.push({
        type: 'heading',
        level: headingMatch[1].length,
        content: headingMatch[2].trim(),
        alignment: currentAlignment(alignmentStack),
      });
      i++;
      continue;
    }

    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line.trim())) {
      blocks.push({ type: 'hr', alignment: currentAlignment(alignmentStack) });
      i++;
      continue;
    }

    if (line.startsWith('```')) {
      const language = line.slice(3).trim().toLowerCase();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      const codeContent = codeLines.join('\n');
      const isMermaid = language === 'mermaid';
      const isPlantUml =
        language === 'plantuml' ||
        language === 'uml' ||
        /@startuml[\s\S]*@enduml/.test(codeContent);
      if (isMermaid || isPlantUml) {
        blocks.push({
          type: 'diagram',
          diagramType: isMermaid ? 'mermaid' : 'plantuml',
          content: codeContent,
          alignment: currentAlignment(alignmentStack),
        });
      } else {
        blocks.push({
          type: 'code',
          content: codeContent,
          language,
          alignment: currentAlignment(alignmentStack),
        });
      }
      i++;
      continue;
    }

    if (line.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].startsWith('>')) {
        quoteLines.push(lines[i].replace(/^>\s?/, ''));
        i++;
      }
      const calloutHeader = quoteLines[0]?.trim().match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]$/i);
      if (calloutHeader) {
        const calloutType = calloutHeader[1].toLowerCase() as NonNullable<
          MarkdownBlock['calloutType']
        >;
        blocks.push({
          type: 'callout',
          calloutType,
          content: quoteLines.slice(1).join('\n').trim(),
          alignment: currentAlignment(alignmentStack),
        });
      } else {
        blocks.push({
          type: 'blockquote',
          content: quoteLines.join('\n'),
          alignment: currentAlignment(alignmentStack),
        });
      }
      continue;
    }

    const listLinePattern = /^(\s*)(?:([-*+])|(\d+)\.)\s+(.*)$/;
    if (listLinePattern.test(line)) {
      const items: string[] = [];
      const listItems: MarkdownListItem[] = [];
      let rootOrdered = false;

      while (i < lines.length) {
        const listMatch = lines[i].match(listLinePattern);
        if (!listMatch) {
          break;
        }
        const indentSpaces = listMatch[1].replace(/\t/g, '  ').length;
        const level = Math.floor(indentSpaces / 2);
        const isOrdered = Boolean(listMatch[3]);
        if (listItems.length === 0) {
          rootOrdered = isOrdered;
        }
        let itemText = listMatch[4];
        let checked: boolean | undefined;
        const taskMatch = itemText.match(/^\[([ xX])\]\s+(.*)$/);
        if (taskMatch) {
          checked = taskMatch[1].toLowerCase() === 'x';
          itemText = taskMatch[2];
        }
        items.push(itemText);
        listItems.push({
          text: itemText,
          level,
          ordered: isOrdered,
          checked,
        });
        i++;
      }

      blocks.push({
        type: 'list',
        items,
        listItems,
        ordered: rootOrdered,
        alignment: currentAlignment(alignmentStack),
      });
      continue;
    }

    const tableSeparatorPattern = /^\s*\|?\s*:?-{3,}:?(?:\s*\|\s*:?-{3,}:?)*\s*\|?\s*$/;
    if (
      line.includes('|') &&
      i + 1 < lines.length &&
      tableSeparatorPattern.test(lines[i + 1].trim())
    ) {
      const tableRows: string[][] = [];
      const headerRow = parseMarkdownTableRow(line);
      if (headerRow.length) {
        tableRows.push(headerRow);
      }
      i += 2;
      while (i < lines.length && lines[i].includes('|')) {
        const row = parseMarkdownTableRow(lines[i]);
        if (row.length > 0) {
          tableRows.push(row);
        }
        i++;
      }
      if (tableRows.length > 0) {
        blocks.push({
          type: 'table',
          rows: tableRows,
          alignment: currentAlignment(alignmentStack),
        });
      }
      continue;
    }

    const imageMatch = line.match(/!\[([^\]]*)\]\(([^)]+)\)/);
    if (imageMatch) {
      blocks.push({
        type: 'image',
        alt: imageMatch[1],
        src: imageMatch[2],
        alignment: currentAlignment(alignmentStack),
      });
      i++;
      continue;
    }

    if (line.trim()) {
      const paragraphLines: string[] = [];
      while (
        i < lines.length &&
        lines[i].trim() &&
        !lines[i].startsWith('#') &&
        !lines[i].startsWith('```') &&
        !lines[i].startsWith('>') &&
        !/^[-*+]\s/.test(lines[i]) &&
        !/^\d+\.\s/.test(lines[i]) &&
        !lines[i].includes('|') &&
        !/^(-{3,}|\*{3,}|_{3,})$/.test(lines[i].trim()) &&
        !/^!\[/.test(lines[i])
      ) {
        paragraphLines.push(lines[i]);
        i++;
        if (paragraphLines.length > 1000) {
          break;
        }
      }
      if (paragraphLines.length > 0) {
        blocks.push({
          type: 'paragraph',
          content: paragraphLines.join(' '),
          alignment: currentAlignment(alignmentStack),
        });
      }
      continue;
    }

    i++;
  }

  return blocks;
}
