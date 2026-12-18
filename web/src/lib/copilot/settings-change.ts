import { createHash } from 'node:crypto';
import { parseDkk } from '../quotes/parse-dkk';
import { inferVatIncluded, type CatalogItem } from '../estimation';
import { PricingItemSchema, type BusinessHours } from '../../contracts/schemas';

type Snapshot = { business_hours: BusinessHours; pricing_catalog: CatalogItem[]; rules: string[] };
const week = ['mon','tue','wed','thu','fri','sat','sun'] as const;
const names = ['monday','tuesday','wednesday','thursday','friday','saturday','sunday'];
const danske = ['mandag','tirsdag','onsdag','torsdag','fredag','lørdag','søndag'];
export function settingCommand(text: string) {
  const command = text.trim().replace(/^(?:(?:please|can you|could you|kan du|vil du)\s+)*/i, '');
  const edit = command.match(/^(?:set|change|adjust|update|skift|opdater|ændr|sæt|ret)\s+(?:(?:our|my|the|vores|min|mine)\s+)?(.+)$/i);
  return edit && /opening hours|business hours|åbningstid|\bhours\b|price|pricing|rate\b|fee\b|pris|takst|service area|coverage area|køreområde|services\b|ydelser/i.test(edit[1]) ? edit[1].replace(/[?.!]$/, '') : null;
}
export function settingsPreview(command: string, data: Snapshot, da: boolean) {
  const t = (d: string, e: string) => da ? d : e;
  const fail = (message: string) => ({ error: message } as const);
  const rule = command.match(/^(service area|coverage area|køreområde|services|ydelser)\s+(?:to|til)\s+([\p{L}\d ,.-]{2,180})$/iu);
  if (rule) {
    const index = /services|ydelser/i.test(rule[1]) ? 0 : 1;
    return { kind: 'rule' as const, index, value: rule[2], label: rule[1] + ' → ' + rule[2] };
  }
  if (/hours|åbningstid/i.test(command)) {
    const normalized = command.toLowerCase().replace(/(?:opening hours|business hours|hours|åbningstid(?:er(?:ne)?)?)/i,'')
      .replace(/\b(?:on|to|til|fra|from|kl\.?|på)\s+/gi,' ').trim().replace(/\s+/g,' ');
    const match = normalized.match(/^(.*?)\s*(\d{1,2})(?:[:.](\d\d))?\s*[-– ]\s*(\d{1,2})(?:[:.](\d\d))?\s*(.*)$/);
    const clarify = t('Angiv dage og klokkeslæt, fx “Sæt åbningstider hverdage 08:00-17:00”. Fremtidige ændringer kan ikke planlægges her.',
      'Specify days and 24-hour times, e.g. “Set opening hours weekdays 08:00-17:00”. Future changes cannot be scheduled here.');
    if (!match) return fail(clarify);
    const day = (match[1] + ' ' + match[6]).trim();
    const index = Math.max(names.indexOf(day), danske.indexOf(day));
    const days = /^(?:weekdays|hverdage|mon(?:day)?\s*[-–]\s*fri(?:day)?|mandag\s*[-–]\s*fredag)$/.test(day) ? week.slice(0,5)
      : /^(?:daily|every day|alle dage)$/.test(day) ? week : index >= 0 ? [week[index]] : [];
    const open = match[2].padStart(2,'0') + ':' + (match[3] ?? '00');
    const close = match[4].padStart(2,'0') + ':' + (match[5] ?? '00');
    if (!days.length || open >= close || ![open,close].every(v => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v))) return fail(clarify);
    const hours = { ...data.business_hours };
    for (const key of days) hours[key] = { ...hours[key], open, close, closed: false };
    const previous = days.map(key => {
      const slot = data.business_hours[key];
      return key + ' ' + (!slot ? '?' : slot.closed ? t('lukket','closed') : slot.open + '–' + slot.close);
    }).join(', ');
    return { kind: 'hours' as const, hours, label: previous + ' → ' + day + ' ' + open + '–' + close };
  }
  const price = command.match(/^(.+?)\s+(?:to|at|til)\s+([\d., ]+)\s*(?:kr\.?|dkk)?\s*(?:(inkl\.? moms|ekskl\.? moms|including vat|excluding vat|incl\.? vat|excl\.? vat))?$/i);
  const clarify = t('Angiv én eksisterende ydelse og en præcis pris med momsstatus.','Specify one existing service and its exact price with VAT status.');
  if (!price) return fail(clarify);
  const amount = parseDkk(price[2]);
  const service = price[1].toLowerCase().replace(/^(?:price for|pris på)\s+|\s+(?:price|rate|fee|pris|takst)$/gi,'');
  const matches = data.pricing_catalog.filter(item => item.service.toLowerCase() === service ||
    (/^(?:hourly|timepris)$/.test(service) && (item.estimate_model === 'per_hour' || /pr\.? time|per hour/i.test(item.unit))));
  if (matches.length !== 1 || !(amount > 0) || !PricingItemSchema.safeParse(matches[0]).success) return fail(clarify);
  const current = matches[0];
  const known = current.vat_included !== undefined || /(?:inkl|ekskl)\.?\s*moms/i.test(current.unit);
  if (!known && !price[3]) return fail(clarify);
  const vat = price[3] ? /^in/i.test(price[3]) : inferVatIncluded(current);
  if (known && vat !== inferVatIncluded(current)) return fail(t('Skift momsstatus i Indstillinger først.', 'Change the VAT basis in Settings first.'));
  const catalog = data.pricing_catalog.map(item => item === current ? { ...item, price_dkk: amount, vat_included: vat } : item);
  return { kind: 'rate' as const, catalog, label: current.service + ' (' + current.unit + ') ' + current.price_dkk + ' → ' + amount +
    (vat ? t(' kr. inkl. moms',' kr. incl. VAT') : t(' kr. ekskl. moms',' kr. excl. VAT')) +
    (current.estimate_min_dkk != null ? t('. Prisintervallet ændres ikke.', '. Estimate range unchanged.') : '') };
}

export function settingRevision(actor: string, requestId: string, snapshot: Snapshot) {
  return createHash('sha256').update(JSON.stringify([actor, requestId, snapshot])).digest('hex');
}
