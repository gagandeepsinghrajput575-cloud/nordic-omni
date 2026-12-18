// Small bilingual index. Retrieve whole sections so exclusions travel with prices.
// The caller supplies only the versioned product reference, never tenant content.
const topics = {
  plans: /what.*(?:included|get)|hvad (?:får|er med|indgår|indeholder)|inkluderet|smaller|mindre|råd|afford|pricey|too much|just (?:the )?receptionist|pris|koster|beløb|betal|abonn|pakke|plan|binding|opsig|måned|forud|rabat|dyrt?|billig|budget|vilkår|aftale|ansatte|medarbejd|\d+ mand|headcount|seats?|team size|users?|employee|cost|pricing|price|how much|prepay|prepaid|monthly|expensive|cheaper|discount|contract|lock.in|trial|free|gratis|setup|opsæt|faktura|invoice|alene|only|kun |2[., ]?400|4[., ]?200|12[., ]?600|kr\b/i,
  calls: /opkald|ringer|telefon|nummer|viderestil|reception|sprog|støj|dialekt|prøv|test|voice|call|phone|number|forward|language|noise|dialect|overflow|24.7|døgnet/i,
  screening: /screen|kvalific|besøg|besigtig|booking|booke|book |aftale|sms|henvend|kunden|pipeline|visit|appointment|enquir|qualif|intake|upload|lead/i,
  quotes: /tilbud|overslag|beregn|moms|regnskab|billede|foto|opmål|ansvar|quote|quoting|estimat|vat\b|photo|picture|accounting|approv|liabil|responsib|integrat|outlook|ordrestyring/i,
  google: /google|gbp|anmeld|review|seo\b|ranking|rangering|profilen/i,
  consent: /optag|samtykke|gemm|lydfil|gdpr|privat|menneske|kontakt|overstil|ansvar|record|consent|privacy|transfer|handoff|human|person\b|contact|liabil|responsib/i,
  settings: /indstil|ændr|ferie|åbningstid|settings|change|holiday|hours|preferences/i,
  benchmarks: /fysisk receptionist|kontorassistent|løn|ansætte|bureau|salary|staffing|human receptionist|real receptionist|hire a|hiring|employing|agency|benchmark/i,
  navigation: /hvor (?:er|finder|ligger|kan)|hvilken fane|menu|hvorhen|portal|where|which tab|navigate|dashboard|find my|simulator/i,
};
type Topic = keyof typeof topics;
export function retrieveProduct(markdown: string, question: string, previous = '') {
  const sections = new Map(markdown.split(/^## /m).slice(1).map(section => {
    const [key, ...body] = section.split('\n');
    return [key.trim(), body.join('\n').trim()];
  }));
  const selected = new Set<Topic>();
  function match(text: string) {
    for (const key of Object.keys(topics) as Topic[]) if (topics[key].test(text)) selected.add(key);
  }
  match(question);
  if (!selected.size || question.trim().split(/\s+/).length <= 6 ||
      /\b(?:that|this|those|it|det|den|dem|så|også|also)\b/i.test(question)) match(previous);
  if (/hvad (?:laver|gør|tilbyder) i|what do you (?:do|offer)|overview|overblik/i.test(question))
    selected.add('calls').add('quotes');
  if (selected.has('google') || selected.has('benchmarks')) selected.add('plans');
  if (selected.has('benchmarks')) selected.add('calls');
  if (selected.has('calls')) selected.add('screening');
  if (!selected.size) selected.add('calls').add('screening').add('quotes');
  const keys = [...selected].sort();
  const facts = keys.map(key => {
    const body = sections.get(key);
    if (!body) throw new Error('Missing product reference section ' + key);
    return { topic: key, body };
  });
  return { keys, facts };
}
