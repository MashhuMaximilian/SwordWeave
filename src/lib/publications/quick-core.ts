import files from './download-metadata.json';

/** Compact core PDFs, separately versioned from the expanded illustrated books. */
export const QUICK_CORE_GUIDES = [
  { id: 'play', title: 'Play SwordWeave', ...files['play'],
    description: 'Resolve checks, repeated attacks, damage, consequences, optional resources and recovery.' },
  { id: 'run', title: 'Run SwordWeave', ...files['run'],
    description: 'Run creatures, companions and vehicles. Compare encounter budgets and guide advancement.' },
  { id: 'create', title: 'Create SwordWeave', ...files['create'],
    description: 'Build characters, choose ranges and dice, and track the cost of abilities and equipment.' },
  { id: 'create-and-publish', title: 'Create & Publish', ...files['create-and-publish'],
    description: 'Create and sell compatible work, give credit, and understand text, artwork and branding rights.' },
] as const;

export type QuickCoreId = typeof QUICK_CORE_GUIDES[number]['id'];
export type QuickCorePlacement = 'books' | 'rules' | 'creating' | 'combat' | 'press' | 'character_guide';
const analyticsIds = { play: 'play_core', run: 'run_core', create: 'create_core', 'create-and-publish': 'creator_guide' } as const;

export function quickCoreDownloadEvent(id: QuickCoreId, placement: QuickCorePlacement) {
  return { name: 'file_download', params: { book_id: analyticsIds[id], edition: 'quick_core', release_version: 'v0.1-alpha', placement } } as const;
}

export function quickCoreMarkdown(ids: readonly QuickCoreId[]) {
  return `## Compact PDF guides\n\n${QUICK_CORE_GUIDES.filter(guide => ids.includes(guide.id)).map(guide =>
    `- [${guide.title}](https://www.swordweave.quest${guide.href}): ${guide.pages} pages. ${guide.description}`,
  ).join('\n')}\n`;
}
