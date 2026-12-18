'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { buttonClass } from '@/components/ui/form';

export function QuoteProgress({ tenantId, quoteId, percent, revision, da }: {
  tenantId: string; quoteId: string; percent?: number | null; revision: string; da: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  return (
    <form className="flex flex-wrap items-center gap-2" onSubmit={async event => {
      event.preventDefault();
      if (busy) return;
      const value = new FormData(event.currentTarget).get('percent');
      if (typeof value !== 'string' || !value.trim()) return;
      setBusy(true);
      setNotice('');
      try {
        const response = await fetch('/api/quotes/offers', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'progress', tenantId, quoteId, percent: Number(value), expectedUpdatedAt: revision }),
        });
        if (!response.ok || !(await response.json()).ok) throw new Error();
        setNotice(da ? 'Gemt' : 'Saved');
        router.refresh();
      } catch {
        setNotice(da ? 'Kunne ikke gemme. Genindlæs og tjek din adgang.' : 'Could not save. Refresh and check your access.');
      } finally {
        setBusy(false);
      }
    }}>
      <label className="flex items-center gap-2">
        {da ? 'Udført arbejde (0–99 %)' : 'Partial work completed (0–99%)'}
        <input key={revision} className="min-h-11 w-20 rounded-lg border bg-transparent px-2"
          name="percent" defaultValue={percent ?? ''} required type="number" min={percent ?? 0} max={99} step={1} disabled={busy} />
      </label>
      <button className={buttonClass('secondary', 'sm')} disabled={busy} type="submit">
        {da ? 'Gem fremdrift' : 'Save progress'}
      </button>
      <span role="status">{notice}</span>
    </form>
  );
}
