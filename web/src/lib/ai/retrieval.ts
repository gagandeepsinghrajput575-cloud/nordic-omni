// Only categories published to the receptionist. Keep aligned with services/retrieval.py.
// owner_preference is an explicitly published operating rule. Automatic owner_memory,
// pending confirmations, workspace documents and unapproved research are private by default.
export const customerCategories = [
  'profile','policy','guardrail','qualification','escalation','tone','onboarding_profile',
  'owner_preference','faq','service','general','pricing','standard','reference','researched_resource','website','public_website',
] as const;
const pinned = new Set(['profile','policy','guardrail','qualification','escalation','tone','onboarding_profile','owner_preference']);
export type CustomerFact = { title: string; content: string; category: string };
const stop = new Set('med det den kan som der fra til jeg min har vil ved skal hvad hvor koster pris for og the and can what how you are with have your about cost price'.split(' '));
function terms(text: string) {
  const normalized = text.toLowerCase()
    .replace(/badeværel\w*|bathrooms?/g,' bathroom ').replace(/varmepump\w*|heat[ -]?pumps?/g,' heatpump ')
    .replace(/flis\w*|tiles?|tiling/g,' tile ').replace(/tag(?:et|arbejde|dækning)?\b|roof\w*/g,' roof ')
    .replace(/gulv\w*|floor\w*/g,' floor ').replace(/betaling\w*|payment\w*/g,' payment ')
    .replace(/køkken\w*|kitchen\w*/g,' kitchen ').replace(/maler\w*|maling|paint\w*/g,' paint ');
  return new Set((normalized.match(/[\p{L}\d]{3,}/gu) ?? []).filter(word => !stop.has(word)));
}

// Rank inside a single already-authorized tenant. No shared index or query logging.
export function rankForTurn<T>(items: readonly T[], label: (item: T) => string, question: string, previous = '') {
  const current = terms(question);
  const prior = terms(previous);
  return items.map(item => {
    let score = 0;
    for (const word of terms(label(item))) {
      if (current.has(word)) score += 10;
      else if (prior.has(word)) score++;
    }
    return { item, score };
  }).sort((a,b) => b.score - a.score);
}

export function selectCustomerFacts<T extends CustomerFact>(rows: T[], question: string, previous = '') {
  const visible = rows.filter(r => customerCategories.some(c => c === r.category));
  const rules = visible.filter(r => pinned.has(r.category));
  const candidates = visible.filter(r => !pinned.has(r.category));
  const ranked = rankForTurn(candidates, r => r.title + ' ' + r.content, question, previous);
  const matches = ranked.filter(r => r.score > 0);
  // A short, ambiguous follow-up should still see basic business context.
  const chosen = matches.length ? matches.slice(0,6) : ranked.filter(r => r.item.category !== 'researched_resource').slice(0,4);
  return [...rules, ...chosen.map(r => r.item)];
}

export function relevantCatalog<T extends {service: string}>(items: T[], question: string, previous = '') {
  const ranked = rankForTurn(items, item => item.service, question, previous);
  const matches = ranked.filter(r => r.score > 0);
  return (matches.length ? matches.slice(0,12) : ranked.slice(0,40)).map(r => r.item);
}

// Private owner context stays separate from customer retrieval. Keep compact
// preferences, and retrieve only matching paragraphs from longer workspace docs.
export function ownerEvidenceForTurn(rows: { title: string; content: string; category: string }[],
  question: string, previous = '') {
  const pieces = rows.flatMap(row => {
    const chunks = row.content.match(/[\s\S]{1,1000}(?:\s|$)|[\s\S]{1,1000}/g) ?? [];
    return chunks.map((content,index) => ({...row, content, index}));
  });
  const ranked = rankForTurn(pieces, row => row.title + ' ' + row.content, question, previous);
  return ranked.filter(({item,score}) => score || (item.category !== 'workspace_doc' && !item.index))
    .slice(0,8).map(({item}) => ({title:item.title, content:item.content}));
}
