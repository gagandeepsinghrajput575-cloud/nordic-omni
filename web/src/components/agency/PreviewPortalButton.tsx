'use client';

import { useState } from 'react';
import { Eye } from 'lucide-react';
import { buttonClass } from '@/components/ui/form';

export function PreviewPortalButton({ tenantId }: { tenantId: string }) {
  const [opening, setOpening] = useState(false);

  async function handlePreview() {
    setOpening(true);
    try {
      const res = await fetch('/api/agency/preview-portal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tenantId }),
      });
      if (res.ok) {
        window.location.href = '/portal';
        return;
      }
    } finally {
      setOpening(false);
    }
  }

  return (
    <button
      type="button"
      onClick={handlePreview}
      disabled={opening}
      className={buttonClass('ghost', 'sm')}
    >
      <Eye size={13} strokeWidth={1.5} aria-hidden />
      {opening ? 'Opening…' : 'Preview App'}
    </button>
  );
}
