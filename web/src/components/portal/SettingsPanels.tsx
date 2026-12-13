'use client';

import { useState, type ReactNode } from 'react';
import { Building2, Clock3, Banknote, Bot, Calculator, BookOpen } from 'lucide-react';
import { Tabs, tabPanelProps } from '@/components/ui/Tabs';

type Section = 'business' | 'hours' | 'pricing' | 'economics' | 'agent' | 'knowledge';

export function SettingsPanels({ isDanish, business, hours, pricing, economics, agent, knowledge, initialSection = 'business' }: {
  isDanish: boolean; business: ReactNode; hours: ReactNode; pricing: ReactNode; economics?: ReactNode; agent: ReactNode; knowledge: ReactNode; initialSection?: Section;
}) {
  const [active, setActive] = useState<Section>(initialSection);
  const [visited, setVisited] = useState<Set<Section>>(() => new Set([initialSection]));
  const handleChange = (next: Section) => {
    setActive(next);
    setVisited((prev) => {
      if (prev.has(next)) return prev;
      const updated = new Set(prev);
      updated.add(next);
      return updated;
    });
  };
  const t = (da: string, en: string) => isDanish ? da : en;
  const items = [
    { id: 'business' as const, label: t('Virksomhed', 'Business'), icon: <Building2 size={15} /> },
    { id: 'hours' as const, label: t('Åbningstider', 'Hours'), icon: <Clock3 size={15} /> },
    { id: 'pricing' as const, label: t('Prisliste', 'Pricing'), icon: <Banknote size={15} /> },
    ...(economics ? [{ id: 'economics' as const, label: t('Enhedsomkostninger', 'Unit Costs'), icon: <Calculator size={15} /> }] : []),
    { id: 'knowledge' as const, label: t('Vidensbase', 'Knowledge Base'), icon: <BookOpen size={15} /> },
    { id: 'agent' as const, label: t('AI-opsætning', 'AI configuration'), icon: <Bot size={15} /> },
  ];
  return (
    <div className="space-y-6">
      <Tabs id="portal-settings" items={items} value={active} onChange={handleChange} label={t('Indstillinger', 'Settings sections')} />
      {/* Mount each tab lazily on first visit, then keep mounted so switching sections never discards unsaved edits. */}
      <div {...tabPanelProps('portal-settings', active, 'business')} className="tab-enter">{visited.has('business') ? business : null}</div>
      <div {...tabPanelProps('portal-settings', active, 'hours')} className="tab-enter">{visited.has('hours') ? hours : null}</div>
      <div {...tabPanelProps('portal-settings', active, 'pricing')} className="tab-enter">{visited.has('pricing') ? pricing : null}</div>
      {economics ? <div {...tabPanelProps('portal-settings', active, 'economics')} className="tab-enter">{visited.has('economics') ? economics : null}</div> : null}
      <div {...tabPanelProps('portal-settings', active, 'knowledge')} className="tab-enter">{visited.has('knowledge') ? knowledge : null}</div>
      <div {...tabPanelProps('portal-settings', active, 'agent')} className="tab-enter">{visited.has('agent') ? agent : null}</div>
    </div>
  );
}
