import type { BookBlock, BookHeading, CoreBook } from './books';
import art from './art.json';
import figures from './figures.json';
import maps from './maps.json';
import worksheets from './worksheets.json';

function blockText(block: BookBlock): string {
  switch (block.type) {
    case 'heading':
    case 'paragraph': return block.text;
    case 'aside': return block.paragraphs.join(' ');
    case 'table': return block.rows.flat().join(' ');
    case 'list': return block.items.join(' ');
    case 'figure': {
      const figure = figures[block.name as keyof typeof figures];
      return figure ? [figure.title, figure.caption].join(' ') : '';
    }
    case 'art': return art[block.name as keyof typeof art]?.caption ?? '';
    case 'map': {
      const map = maps[block.name as keyof typeof maps];
      return map ? [map.title, map.caption, ...map.rooms.flatMap(room => room.slice(2)), ...map.routeTexts, ...map.notes].join(' ') : '';
    }
    case 'worksheet': {
      const sheet = worksheets[block.name as keyof typeof worksheets];
      return sheet ? [sheet.title, ...sheet.fields.flat()].join(' ') : '';
    }
    case 'index': return '';
  }
}

function normalize(text: string) {
  return text.replace(/[’‘]/g, "'").replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim().toLowerCase();
}

/** Associate each block with its nearest heading once. Only index visible link labels. */
export function readerIndex(book: CoreBook) {
  const chapters: BookHeading[] = [];
  const sections: { heading: BookHeading; chapter: number; text: string }[] = [];
  for (const block of book.blocks) {
    if (block.type === 'heading') {
      if (block.level === 2) chapters.push(block);
      sections.push({ heading: block, chapter: chapters.length - 1, text: '' });
    }
    const section = sections.at(-1);
    if (!section) continue;
    const text = blockText(block).replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/[*\x60]/g, '');
    section.text += ' ' + normalize(text);
  }
  return {
    chapters,
    sections,
    search(query: string) {
      const term = normalize(query);
      return term ? sections.filter(s => s.text.includes(term)).map(s => s.heading) : book.headings;
    },
  };
}

/** Return the last heading at or above the reading line, including jumps into long sections. */
export function currentSection(count: number, reached: (index: number) => boolean): number {
  let first = 0;
  let end = count;
  while (first < end) {
    const mid = Math.floor((first + end) / 2);
    if (reached(mid)) first = mid + 1;
    else end = mid;
  }
  return first - 1;
}
