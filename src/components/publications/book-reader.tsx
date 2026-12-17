'use client';

import { Fragment, memo, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { ArrowLeft, ArrowRight, BookOpen, ChevronDown, Download, Moon, Search, Sun, X } from 'lucide-react';
import { useGlobalControls } from '@/components/layout/global-controls';
import type { CoreBook, BookBlock } from '@/lib/publications/books';
import { currentSection, readerIndex } from '@/lib/publications/reader-index';
import CORE_BOOKS from '@/lib/publications/catalogue.json';
import BOOK_FIGURES from '@/lib/publications/figures.json';
import BOOK_ART from '@/lib/publications/art.json';
import BOOK_MAPS from '@/lib/publications/maps.json';
import BOOK_SHEETS from '@/lib/publications/worksheets.json';
import { TrackLink } from '@/components/analytics/track-link';
import { bookPdfDownloads, bookDownloadEvent } from '@/lib/publications/downloads';

/** Render the deliberately small manuscript grammar as React text, never HTML. */
function Inline({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[[^\]]+\]\((?:https?:\/\/[^)]+|#[^)]+)\))/g);
  return <>{parts.map((part, i) => {
    if (part.startsWith('**')) return <strong key={i}>{part.slice(2, -2)}</strong>;
    if (part.startsWith('*')) return <em key={i}>{part.slice(1, -1)}</em>;
    if (part.startsWith('`')) return <code key={i}>{part.slice(1, -1)}</code>;
    const link = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    if (link) return <a key={i} href={link[2]}>{link[1]}</a>;
    return <Fragment key={i}>{part}</Fragment>;
  })}</>;
}

function RenderBlock({ block }: { block: BookBlock }) {
  if (block.type === 'heading') { const H = block.level === 2 ? 'h2' : 'h3'; return <H id={block.id}><a href={`#${block.id}`}><Inline text={block.text}/></a></H>; }
  if (block.type === 'paragraph') return <p className={block.text.startsWith('**Alpha rule pending') ? 'sw-book-pending' : block.text.startsWith('**Default') ? 'sw-book-rule' : undefined}><Inline text={block.text}/></p>;
  if (block.type === 'list') { const List = block.ordered ? 'ol' : 'ul'; return <List>{block.items.map((text, i) => <li key={i}><Inline text={text}/></li>)}</List>; }
  if (block.type === 'aside') return <aside className="sw-book-example">{block.paragraphs.map((text, i) => <p key={i}><Inline text={text}/></p>)}</aside>;
  if (block.type === 'table') return <div className="sw-book-table-wrap" role="group" tabIndex={0} aria-label="Reference table, scroll horizontally if needed"><table><thead><tr>{block.rows[0]?.map((text, i) => <th key={i} scope="col"><Inline text={text}/></th>)}</tr></thead><tbody>{block.rows.slice(1).map((row, i) => <tr key={i}>{row.map((text, j) => j === 0 ? <th scope="row" key={j}><Inline text={text}/></th> : <td key={j}><Inline text={text}/></td>)}</tr>)}</tbody></table></div>;
  if (block.type === 'index') return null;
  if (block.type === 'art') {
    const art = (BOOK_ART as Record<string, { caption: string; path: string; width: number; height: number; transparent: boolean }>)[block.name];
    if (!art) return null;
    return <figure className={`sw-book-art${art.transparent ? ' sw-book-art--spot' : ''}`}><Image unoptimized src={art.path} alt={art.caption} width={art.width} height={art.height}/><figcaption>{art.caption}</figcaption></figure>;
  }
  if (block.type === 'worksheet') {
    const sheet = (BOOK_SHEETS as Record<string, { title: string; fields: string[][] }>)[block.name];
    if (!sheet) return null;
    return <section className="sw-book-sheet" aria-label={sheet.title}><p>Optional table tool. Copy or print for your game. These fields record your group’s agreements.</p><dl>{sheet.fields.map(([name, hint]) => <div key={name}><dt>{name}</dt><dd>{hint}<span className="sw-book-writing-lines" aria-hidden="true"/></dd></div>)}</dl></section>;
  }
  if (block.type === 'map') {
    const map = (BOOK_MAPS as Record<string, { title: string; caption: string; rooms: (string | number)[][]; routes: (string | number)[][]; routeTexts: string[]; notes: string[] }>)[block.name];
    if (!map) return null;
    return <figure className="sw-book-figure sw-book-map"><div className="sw-book-figure-visual"><Image unoptimized className="sw-book-figure--light" src={`/books/figures/${block.name}-light.svg`} alt={map.title} width={360} height={425}/><Image unoptimized className="sw-book-figure--dark" src={`/books/figures/${block.name}-dark.svg`} alt={map.title} width={360} height={425}/></div><figcaption>{map.caption}</figcaption><details className="sw-book-map-key"><summary>Locations and routes in text</summary><ul>{map.rooms.map((room) => <li key={String(room[2])}>{room[2]}: {room[3]}</li>)}{map.routeTexts.map(route => <li key={route}>{route}</li>)}{map.notes.map(note => <li key={note}>{note}</li>)}</ul></details></figure>;
  }
  const figure = (BOOK_FIGURES as Record<string, { title: string; caption: string }>)[block.name];
  if (!figure) return null;
  return <figure className="sw-book-figure"><div className="sw-book-figure-visual" role="group" tabIndex={0} aria-label={`${figure.title}. Scroll horizontally if needed.`}><Image unoptimized className="sw-book-figure--light" src={`/books/figures/${block.name}-light.svg`} alt={figure.title} width={720} height={block.name === 'composition' ? 310 : 224}/><Image unoptimized className="sw-book-figure--dark" src={`/books/figures/${block.name}-dark.svg`} alt={figure.title} width={720} height={block.name === 'composition' ? 310 : 224}/></div><figcaption>{figure.caption} <span className="sw-book-figure-hint">Swipe or scroll across the diagram.</span></figcaption></figure>;
}

// The manuscript can contain over a thousand blocks. Scrolling and searching
// change the surrounding controls, leaving the reading panel and its focus intact.
const Manuscript = memo(function Manuscript({ book }: { book: CoreBook }) {
  return <>{book.blocks.map((block, i) => block.type === 'index'
    ? <nav key={i} className="sw-book-topic-index" aria-label="Alphabetical topic index">
        {book.headings.filter(h => h.id !== 'topic-index').sort((a, b) => a.text.localeCompare(b.text, 'en')).map(h =>
          <a key={h.id} href={`#${h.id}`}>{h.text}</a>)}
      </nav>
    : <RenderBlock key={block.type === 'heading' ? block.id : i} block={block}/>)}</>;
});

function useReadingPosition(book: CoreBook) {
  const [active, setActive] = useState(-1);
  const [saved, setSaved] = useState('');
  useEffect(() => {
    const key = `sw-book-position:${book.slug}`;
    const nodes = book.headings.map(h => document.getElementById(h.id));
    const first = nodes[0];
    if (!first) return;
    let last = -1;
    let frame = 0;
    let line = 0;
    const update = () => {
      frame = 0;
      const section = currentSection(nodes.length, index => (nodes[index]?.getBoundingClientRect().top ?? Infinity) <= line);
      if (section === last) return;
      last = section;
      setActive(section);
      const heading = book.headings[section];
      if (heading) {
        try { localStorage.setItem(key, heading.id); } catch { /* Reading also works without storage. */ }
      }
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };
    const resize = () => {
      // Match the CSS anchor offset and allow for a small shift as fonts settle.
      line = parseFloat(getComputedStyle(first).scrollMarginTop) + 8;
      schedule();
    };
    const restore = requestAnimationFrame(() => {
      try {
        const previous = localStorage.getItem(key);
        if (previous && book.headings.some(h => h.id === previous)) setSaved(previous);
      } catch { /* Storage is optional. */ }
    });
    resize();
    const observer = new ResizeObserver(resize);
    if (first.parentElement) observer.observe(first.parentElement);
    window.addEventListener('resize', resize);
    window.addEventListener('scroll', schedule, { passive: true });
    return () => {
      cancelAnimationFrame(restore);
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('resize', resize);
      window.removeEventListener('scroll', schedule);
    };
  }, [book]);
  return { active, saved };
}

function ReadingView({ book }: { book: CoreBook }) {
  const downloads = bookPdfDownloads(book);
  const { dark, toggleDark } = useGlobalControls();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const contents = useRef<HTMLDetailsElement>(null);
  const pdfMenu = useRef<HTMLDetailsElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const index = useMemo(() => readerIndex(book), [book]);
  const results = useMemo(() => index.search(query), [index, query]);
  const { active, saved } = useReadingPosition(book);
  const section = index.sections[active];
  const chapter = section?.chapter ?? -1;
  const previous = chapter === 0 ? 'book-start' : index.chapters[chapter - 1]?.id;
  const next = index.chapters[chapter + 1]?.id;

  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 901px)');
    const apply = () => setOpen(desktop.matches);
    const frame = requestAnimationFrame(apply);
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (pdfMenu.current?.open) {
        pdfMenu.current.open = false;
        pdfMenu.current.querySelector('summary')?.focus();
      } else if (contents.current?.open && !desktop.matches) {
        setOpen(false);
        contents.current.querySelector('summary')?.focus();
      }
    };
    const dismiss = (event: Event) => {
      const target = event.target as Node;
      if (pdfMenu.current?.open && !pdfMenu.current.contains(target)) pdfMenu.current.open = false;
      if (contents.current?.open && !desktop.matches && !contents.current.contains(target)) setOpen(false);
    };
    desktop.addEventListener('change', apply);
    window.addEventListener('keydown', escape);
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', dismiss);
    return () => {
      cancelAnimationFrame(frame);
      desktop.removeEventListener('change', apply);
      window.removeEventListener('keydown', escape);
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
    };
  }, []);

  useEffect(() => {
    const list = contents.current?.querySelector('nav:not(.sw-book-switch)');
    if (list && query.trim()) list.scrollTop = 0;
  }, [query]);

  // Keep the current entry visible after a deep link or a long jump. Move only
  // the contents list, never the reader or an in-progress search.
  useEffect(() => {
    if (!open || query.trim()) return;
    const link = contents.current?.querySelector<HTMLAnchorElement>('a[aria-current="location"]');
    const list = link?.parentElement;
    if (!link || !list || list.contains(document.activeElement)) return;
    const item = link.getBoundingClientRect();
    const bounds = list.getBoundingClientRect();
    if (item.top < bounds.top || item.bottom > bounds.bottom) {
      list.scrollTop += item.top - bounds.top - (bounds.height - item.height) / 2;
    }
  }, [open, query, active]);

  return <div className="sw-book-reader" id="book-start">
    <header className="sw-book-toolbar">
      <Link href="/books"><ArrowLeft size={16} aria-hidden="true"/> All books</Link>
      <span>{book.short} <small>v0.1 alpha</small></span>
      <div>
        <button type="button" onClick={toggleDark} aria-label={`Switch to ${dark ? 'light' : 'dark'} theme`}>{dark ? <Sun size={17}/> : <Moon size={17}/>}</button>
        <details ref={pdfMenu} className="sw-book-pdf-menu">
          <summary><Download size={16} aria-hidden="true"/><span>PDF</span><ChevronDown size={13} aria-hidden="true"/></summary>
          <div>{downloads.map(pdf => <TrackLink event={bookDownloadEvent(book.slug, pdf.href, 'reader')} key={pdf.href} href={pdf.href} title={pdf.detail || undefined}
            onClick={() => { if (pdfMenu.current) pdfMenu.current.open = false; }}>{pdf.label}</TrackLink>)}</div>
        </details>
      </div>
    </header>
    <div className="sw-book-reader-layout">
      <details className="sw-book-contents" ref={contents} open={open} onToggle={e => setOpen(e.currentTarget.open)}>
        <summary><BookOpen size={16} aria-hidden="true"/> Contents &amp; search <ChevronDown size={15} aria-hidden="true"/></summary>
        <div className="sw-book-contents-body">
          <nav aria-label="Core books" className="sw-book-switch">{CORE_BOOKS.map(b =>
            <Link key={b.slug} href={`/books/${b.slug}`} aria-current={book.slug === b.slug ? 'page' : undefined}>{b.short}</Link>)}</nav>
          <div className="sw-book-search">
            <Search size={15} aria-hidden="true"/>
            <input ref={input} aria-label="Search this book" type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Find a rule or example…"/>
            {query && <button type="button" onClick={() => { setQuery(''); input.current?.focus(); }} aria-label="Clear book search"><X size={14}/></button>}
          </div>
          {query.trim() && <p role="status">{results.length === 0 ? 'No matching sections. Try a shorter phrase.' : `${results.length} matching section${results.length === 1 ? '' : 's'}`}</p>}
          <nav aria-label={`${book.title} contents`}>{results.map(h =>
            <a key={h.id} className={h.level === 2 ? 'is-chapter' : undefined} href={`#${h.id}`} aria-current={section?.heading.id === h.id ? 'location' : undefined}
              onClick={() => { if (window.matchMedia('(max-width: 900px)').matches) setOpen(false); }}>{h.text}</a>)}</nav>
        </div>
      </details>
      <article className="sw-book-text">
        <header className={`sw-book-title sw-book-title--${book.accent}`}>
          <p className="sw-book-kicker">SwordWeave · {book.version} · Free digital edition</p>
          <h1>{book.title}</h1>
          <p>{book.subtitle}</p>
          <div className="sw-book-editions">{downloads.map(pdf =>
            <TrackLink event={bookDownloadEvent(book.slug, pdf.href, 'reader')} key={pdf.href} href={pdf.href} title={pdf.detail || undefined}><Download size={15} aria-hidden="true"/> {pdf.label}</TrackLink>)}
            <span>Text &amp; diagrams: CC BY 4.0</span>
          </div>
          {saved && <a className="sw-book-resume" href={`#${saved}`}>Continue from {book.headings.find(h => h.id === saved)?.text} <ArrowRight size={14} aria-hidden="true"/></a>}
        </header>
        <Manuscript book={book}/>
        <footer className="sw-book-end">
          <Link href="/books">Choose another book <ArrowRight size={16} aria-hidden="true"/></Link>
          <Link href="/rules">Open the quick rules guide</Link>
          <a href="https://buymeacoffee.com/mashhul" target="_blank" rel="noopener noreferrer">Support SwordWeave · optional</a>
        </footer>
      </article>
    </div>
    <nav className="sw-book-chapter-nav" aria-label="Move between chapters">
      <a href={previous ? `#${previous}` : undefined} aria-disabled={!previous} aria-label={chapter === 0 ? 'Back to book title' : 'Previous chapter'}><ArrowLeft size={16}/><span>Previous</span></a>
      <span>{index.chapters[chapter]?.text ?? book.title}</span>
      <a href={next ? `#${next}` : undefined} aria-disabled={!next} aria-label="Next chapter"><span>Next</span><ArrowRight size={16}/></a>
    </nav>
  </div>;
}

export function BookReader({ book }: { book: CoreBook }) {
  return <ReadingView key={book.slug} book={book}/>;
}
