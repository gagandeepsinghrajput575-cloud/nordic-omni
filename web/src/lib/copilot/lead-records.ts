import type { ProjectEstimateRow } from '@/lib/db/queries';

// Keep source records intact. Collapse repeated generated notes in the read model only.
export function leadSummary(raw?: string | null): string {
  const seen = new Set<string>();
  return (raw ?? '')
    .replace(/\[(?:visitor|unverified_caller_id):[^\]]+\]/g, '')
    .split(/\r?\n|(?=\[KUNDEFEEDBACK\b)/i)
    .map(line => line.trim())
    .filter(line => {
      if (!/^(?:\[KUNDEFEEDBACK\b|Overslag:|Estimate:)/i.test(line)) return Boolean(line);
      const key = line.toLowerCase().replace(/\s+/g, ' ').replace(/[. ]+$/, '');
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .join('\n');
}

export function distinctEstimates(rows: ProjectEstimateRow[]): ProjectEstimateRow[] {
  const seen = new Set<string>();
  return rows.filter(row => {
    // Ignore regenerated commentary when the scope and commercial terms match.
    const fields = [row.project_type, row.scope_details, row.square_meters,
      row.estimated_min_dkk, row.estimated_max_dkk, row.estimated_value_dkk,
      row.estimated_hours_min, row.estimated_hours_max, row.calendar_days_min,
      row.calendar_days_max, row.contingency_min_dkk, row.contingency_max_dkk];
    const key = JSON.stringify(fields, (_, value) =>
      typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').replace(/[. ]+$/, '').toLowerCase() : value);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
