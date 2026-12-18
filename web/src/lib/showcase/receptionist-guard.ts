import { explicitHours } from '../estimation';
import { moneyDkk } from '../quotes/money';
import type { receptionistFacts } from './receptionist-facts';
import type { ProjectScopeState } from '../identity/customer-linking';

type Business = ReturnType<typeof receptionistFacts>;
const money = (n: number) => n.toLocaleString('da-DK', { maximumFractionDigits: 2 }) + ' kr.';
const emergencyItem = /akut|udrykning|emergency|call[- ]?out/i;
const currency = /\b(?:kr(?:oner)?|dkk|eur|usd|dollars?)\b|[$€£]|\d[., ]\d{3}\b/i;
const priceAsk = /\b(?:pris\w*|koster|overslag|hvad tager|estimates?|how much|costs?|prices?|rates?|charges?|beregn|calculate)\b/i;

export function emergencyFee(facts: Business, da: boolean) {
  const fees = facts.prices.filter(p => (p.model === 'callout' || emergencyItem.test(p.service)) && p.listPriceDKK);
  const urgent = fees.filter(p => /akut|emergency/i.test(p.service));
  const candidates = urgent.length ? urgent : fees;
  const item = candidates.length === 1 ? candidates[0] : undefined;
  const fee = item?.listPriceDKK ?? (!candidates.length ? facts.emergency.feeDKK : undefined);
  if (!fee) return '';
  const vat = item ? (item.vatIncluded ? (da ? ' inkl. moms' : ' incl. VAT') : (da ? ' ekskl. moms' : ' excl. VAT')) : '';
  return da ? ' Udkaldsgebyret er ' + money(fee) + vat + '. Reparation er ikke med i beløbet.'
    : ' The call-out fee is ' + money(fee) + vat + '. This is separate from repair costs.';
}

export function qualify(text: string, patch: ProjectScopeState) {
  const budget = text.match(/(?:budget(?:tet)?(?: is| er| på| of)?\s*:?\s*)\d[\d., ]*(?:kr\.?|DKK)?/i);
  const timeline = text.match(/\b(?:i morgen|i dag|næste uge|næste måned|hurtigst muligt|today|tomorrow|next week|next month|asap)\b/i);
  if (budget) patch.budgetNote = budget[0].trim();
  if (timeline) patch.timelineNote = timeline[0];
  if (/^[1-9]\d{3}$/.test(text.trim())) patch.postcode = text.trim();
  return patch;
}

function category(value: string): string[] {
  return value.toLowerCase().replace(/flis\w*|tiling|tiles?/g,' tile ').replace(/badeværel\w*|bathrooms?/g,' bath ')
    .replace(/gulv\w*|flooring|floors?/g,' floor ').replace(/maling|maler\w*|painting/g,' paint ')
    .replace(/timepris|hourly|timetakst/g,' hourly ').match(/[\p{L}]{4,}/gu) ?? [];
}

const generalFollowUp = /^(?:(?:og|and|så|roughly|cirka|ca\.?)\s+)*(?:hvad (?:vil det koste|koster (?:det|den|det så))|what (?:does|would|will) (?:it|that) cost|how much(?: (?:is|for) (?:it|that))?|pris(?:en)?|price|cost|estimate)(?:\s+(?:cirka|ca\.?|roughly|approximately|så|i alt|in total|around))*[ ?.!]*$/i;
const jobs = /\b(?:bath|tile|floor|paint|hourly|roof|plumbing|kitchen|varmepumpe|køkken|tagarbejde)\b/i;

function serviceMatches(text: string, facts: Business) {
  const terms = category(text);
  const exact = facts.prices.filter(item => text.toLowerCase().includes(item.service.toLowerCase()));
  if (exact.length === 1) return exact;
  const scored = facts.prices.map(item => {
    const words = new Set(category(item.service.split('(')[0]));
    const score = [...words].filter(w => terms.includes(w) && !/^(?:pris|price|with|eller|inkl|ekskl|arbejde|service|time)$/.test(w)).length;
    return { item, score };
  });
  const best = Math.max(0,...scored.map(x => x.score));
  return scored.filter(x => x.score > 0 && x.score === best).map(x => x.item);
}

export function rememberJob(text: string, facts: Business, scope: ProjectScopeState, areaProvided: boolean) {
  const matches = serviceMatches(text,facts);
  const topic = category(text).find(w => jobs.test(w));
  const next = matches.length === 1 ? matches[0].service : topic;
  if (!next) return;
  // Keep the established project (and its measured area) unless this turn brings
  // a new measurement or the topic belongs to the same trade. A question about a
  // different service must not wipe the bathroom scope or null the square metres.
  const established = scope.projectType;
  const related = established
    ? category(established).some(word => category(next).includes(word))
    : true;
  if (!established || areaProvided || related) scope.projectType = next;
}

export function emergencyState(text: string, triggered: boolean, previous: unknown) {
  if (/\b(?:leak (?:has )?stopped|water is off|no longer leaking|lækagen er stoppet|vandet er lukket|ikke længere akut)\b/i.test(text)
      && !/gas|brand|fire|shock|strømstød/i.test(text)) return false;
  if (triggered) return true;
  if (/\b(?:resolved|sorted|fixed now|problem solved|afklaret|løst|stoppet|ordnet|ikke akut|not urgent|under control|under kontrol)\b/i.test(text)) return false;
  if (/\b(?:still leaking|stadig vand|stadig akut|getting worse)\b/i.test(text)) return previous === true;
  // Changing the subject ends emergency routing, not the historical record.
  if (/(?:åbningstid|åbent|opening hours|\bopen\b|service area|dækker|kører (?:du|i) til|do you (?:cover|serve)|heat pump|varmepumpe|badeværelse|bathroom|fliser|tiles)|\d\s*(?:m²|m2|kvm)|\d\s*[x×]\s*\d/i.test(text)) return false;
  return previous === true;
}

// Prices are computed from one identifiable catalog line. Never blend an owner's
// labor rate with an unsourced material rate or treat a per-unit rate as a total.
export function demoPrice(text: string, facts: Business, scope: ProjectScopeState, da: boolean, force = false) {
  const t = (d: string, e: string) => da ? d : e;
  const userAmount = /\d\s*(?:kr\b|dkk\b)/i.test(text);
  if (!force && !priceAsk.test(text) && !(userAmount && /m²|m2|hour|time/i.test(text))) return null;
  if (userAmount && !/inkl\.? moms|ekskl\.? moms|incl(?:uding|\.)? vat|excl(?:uding|\.)? vat/i.test(text))
    return t('Er det angivne beløb inkl. eller ekskl. moms?', 'Does the amount you supplied include VAT?');
  const percentages = [...text.matchAll(/(?<![\d.,-])(\d{1,3}(?:[.,]\d{1,2})?)\s*%/g)];
  const wasteRequested = /\b(?:spild|waste)\b/i.test(text);
  const waste = wasteRequested && percentages.length === 1 ? Number(percentages[0][1].replace(',', '.')) : 0;
  if (userAmount || /(?:rabat|discount|markup|avance)/i.test(text) || (percentages.length && !wasteRequested))
    return t('Kontoret skal bekræfte en beregning med egne priser, spild eller rabatter.', 'The office needs to check calculations involving custom rates, waste or discounts.');
  const current = serviceMatches(text, facts);
  const followUp = generalFollowUp.test(text.trim());
  const matches = current.length || !followUp || !scope.projectType ? current : serviceMatches(scope.projectType, facts);
  if (matches.length > 1) {
    const options = matches.slice(0,3).map(p => p.service.split('(')[0].trim()).join(da ? ' eller ' : ' or ');
    return t('Mener du ', 'Do you mean ') + options + '?';
  }
  if (!matches.length && followUp && scope.projectType) {
    const job = scope.projectType === 'bath' ? t('badeværelset','the bathroom') : scope.projectType;
    const size = scope.squareMeters ? ' (' + scope.squareMeters + ' m²)' : '';
    return t('Jeg har ingen bekræftet samlet pris for ', 'I have no verified total for ') + job + size +
      t('. Hvilket arbejde skal udføres?', '. What work do you need done?');
  }
  const item = matches.length === 1 ? matches[0] : undefined;
  if (!item) return t('Hvilken ydelse skal jeg slå op i prislisten?', 'Which service should I look up in the price list?');
  if (scope.projectType && scope.projectType !== item.service && !/\d\s*(?:m²|m2|kvm)/i.test(text)) scope.squareMeters = null;
  scope.projectType = item.service;
  const area = item.model === 'per_square_meter' || (!item.model && /m²|m2|kvm/i.test(item.unit));
  const hourly = item.model === 'per_hour' || (!item.model && /time|hour/i.test(item.unit));
  const hours = explicitHours(text);
  const qty = area ? scope.squareMeters : hourly ? hours : 1;
  const vat = item.vatIncluded ? 0 : 0.25;
  const unit = area ? '/m²' : hourly ? t('/time','/hour') : ' ' + item.unit;
  const label = item.service + ' · ';
  const basis = t(' inkl. moms', ' incl. VAT');
  const rate = item.listPriceDKK ? money(moneyDkk(item.listPriceDKK,vat)) + unit + basis : '';
  const low = item.lowDKK ?? item.listPriceDKK;
  const high = item.highDKK ?? item.listPriceDKK;
  if (!low || !high || high < low) return t('Kontoret skal bekræfte prisen.', 'The office needs to confirm this price.');
  if (!qty || qty <= 0 || qty > 100000 || (area && scope.scopeReviewRequired)) {
    return label + (rate || money(moneyDkk(low,vat)) + '–' + money(moneyDkk(high,vat)) + unit + basis) +
      (area ? t('. Hvor mange m²?', '. How many m²?') : t('. Hvor mange timer?', '. How many hours?'));
  }
  if (wasteRequested) {
    if (!area || !/material(?:e|s)?\b|materialer|material only/i.test(item.service + ' ' + item.unit) ||
        /arbejd|labou?r|montage|installation/i.test(item.service + ' ' + item.unit) ||
        !(waste > 0 && waste <= 100) || /uden|without|already|allerede/i.test(text)) {
      return t('Kontoret skal bekræfte materialedelen og spildprocenten først.',
        'The office needs to verify the material component and waste percentage first.');
    }
  }
  const total = money(moneyDkk(low,vat,qty,waste)) + (low === high ? '' : '–' + money(moneyDkk(high,vat,qty,waste)));
  const wasteNote = waste ? ' + ' + waste + t('% materialespild', '% material waste') : '';
  return label + (rate && qty !== 1 ? rate + '. ' : '') + t('Vejledende pris', 'Non-binding estimate') +
    (area || hourly ? ' (' + qty + (area ? ' m²' : t(' timer',' hours')) + wasteNote + ')' : '') + ' ' + total + basis + '.';
}

export function guardDemoReply(reply: string, text: string, facts: Business, scope: ProjectScopeState, da: boolean) {
  if (/\d\s*[+×*\/=]\s*\d|\d\s*-\s*\d+\s*=/.test(reply) && scope.squareMeters)
    return (da ? 'Det samlede areal er ' : 'The total area is ') + scope.squareMeters + ' m².';
  if (currency.test(reply) || /\b\d{5,}\b|^\s*\d{3,4}\s*[.!]?\s*$|(?:det bliver|det bliver cirka|løber op i|regn med|omkring|cirka|ca\.|det er|comes to|that[’']?ll be|it will be|it would be|around|roughly|about)\s*\d{2,}(?![\d:]|\s*(?:m²|m2|timer|hours|days|dage)\b)/i.test(reply) || /(?:price|pris|total|cost|koster|estimate).{0,32}\d/i.test(reply))
    return demoPrice(text, facts, scope, da, true)!;
  return reply;
}
