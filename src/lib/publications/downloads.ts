import files from './download-metadata.json';

function edition(file: { href: string; bytes: number; pages: number }, title: string, format: string, href = file.href) {
  return {
    href,
    label: `${title} PDF (${(file.bytes / 1_000_000).toFixed(1)} MB)`,
    detail: `${file.pages} pages · ${format} edition`,
  };
}

export function bookPdfDownloads(book: { slug: string; lightPdf: string; darkPdf: string }) {
  if (book.slug === 'players-handbook') return [
    edition(files['players-handbook'], 'Illustrated', 'Interwoven', book.lightPdf),
    edition(files['players-handbook-full'], 'High-resolution', 'Interwoven'),
    edition(files['players-handbook-dark'], 'Dark', 'Screen', book.darkPdf),
  ];
  if (book.slug === 'game-masters-guide') return [
    edition(files['game-masters-guide'], 'Illustrated', 'Organic-edge', book.lightPdf),
    edition(files['game-masters-guide-full'], 'High-resolution', 'Organic-edge'),
    edition(files['game-masters-guide-dark'], 'Dark', 'Screen', book.darkPdf),
  ];
  if (book.slug === 'srd') return [
    edition(files.srd, 'Reference', 'Reference', book.lightPdf),
    edition(files['srd-dark'], 'Dark', 'Screen', book.darkPdf),
  ];
  return [
    { href: book.lightPdf, label: 'Light PDF', detail: '' },
    { href: book.darkPdf, label: 'Dark PDF', detail: '' },
  ];
}

export function bookDownloadEvent(slug: string, href: string, placement: 'home' | 'books' | 'reader' | 'press') {
  const book_id = slug === 'players-handbook' ? 'phb' : slug === 'game-masters-guide' ? 'gm_guide' : 'srd';
  const edition = href.includes('-dark') ? 'dark'
    : slug === 'players-handbook' ? (href.endsWith('-full.pdf') ? 'interwoven_full' : 'interwoven')
    : slug === 'game-masters-guide' ? (href.endsWith('-full.pdf') ? 'gm_organic_full' : 'gm_organic')
    : 'srd_reference';
  return { name: 'file_download', params: { book_id, edition, release_version: 'v0.1-alpha', placement } } as const;
}
