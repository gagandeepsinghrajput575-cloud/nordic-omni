'use client';

import { leadSummary } from '@/lib/copilot/lead-records';

import { useEffect, useId, useMemo, useRef, useState, useTransition } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowRight,
  ExternalLink,
  FileText,
  Kanban,
  List,
  Mail,
  MessageSquare,
  Phone,
  Plus,
  Search,
  SearchX,
  Users,
  X,
} from 'lucide-react';
import type { ContactRow } from '@/lib/db/queries';
import { TranslatableText } from '@/components/portal/TranslatableText';
import { useEffectiveDanish } from '@/lib/i18n/LocaleContext';
import { getDictionary } from '@/lib/i18n/locale';
import { STAGES } from '@/lib/pipeline';
import { moveCallerStageAction } from '@/app/(client)/portal/leads/actions';
import { Badge, Card, StagePill } from '@/components/ui/core';
import { Term } from '@/components/ui/Term';
import { Avatar, EmptyState, ScoreBar } from '@/components/ui/feedback';
import { buttonClass, Input, Select } from '@/components/ui/form';
import { useFocusTrap } from '@/components/ui/overlay';
import { SPRING, SPRING_DRAWER, springFor } from '@/lib/motion/springs';
import { formatDkk } from '@/lib/i18n/format';

export function CallerDirectory({
  contacts,
  isDanish,
  previewHref,
  previewQuoteHref,
  initialStage,
  initialQuery,
  initialSelectedId,
  emergencyContactIds,
}: {
  contacts: ContactRow[];
  isDanish: boolean;
  previewHref?: string;
  previewQuoteHref?: string;
  initialStage?: string;
  initialQuery?: string;
  initialSelectedId?: string;
  /** Contact ids with an open urgency>=4 escalation; drives the emergency filter. */
  emergencyContactIds?: string[];
}) {
  const id = useId();
  const reduceMotion = useReducedMotion();
  const effectiveDanish = useEffectiveDanish(isDanish);
  const dict = getDictionary(effectiveDanish ? 'da' : 'en');
  const t = (da: string, en: string) => (effectiveDanish ? da : en);
  const dkk = (value: number) => formatDkk(value, effectiveDanish ? 'da' : 'en');
  const [items, setItems] = useState<ContactRow[]>(contacts);

  useEffect(() => {
    setItems(contacts);
  }, [contacts]);
  const [viewMode, setViewMode] = useState<'kanban' | 'list'>('kanban');
  const [query, setQuery] = useState(initialQuery ?? '');
  const [stage, setStage] = useState(
    initialStage && STAGES.some(([key]) => key === initialStage) ? initialStage : 'all',
  );
  // ?stage= focuses a column (highlight + scroll). It never reorders cards.
  const [focusStage, setFocusStage] = useState<string | null>(
    initialStage && STAGES.some(([key]) => key === initialStage) ? initialStage : null,
  );
  const [ai, setAi] = useState('all');
  const [selectedId, setSelectedId] = useState<string | null>(initialSelectedId ?? null);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragOverStage, setDragOverStage] = useState<string | null>(null);
  const [moveError, setMoveError] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    setMounted(true);
    if (window.innerWidth < 768) {
      setViewMode('list');
    }
  }, []);

  // A tile on Today (or a stage counter) can navigate here while this component
  // is already mounted, so follow changes to the URL's stage param.
  useEffect(() => {
    if (!initialStage || !STAGES.some(([key]) => key === initialStage)) return;
    setStage(initialStage);
    setFocusStage(initialStage);
  }, [initialStage]);

  const columnRefs = useRef<Record<string, HTMLElement | null>>({});
  useEffect(() => {
    if (!focusStage || viewMode !== 'kanban') return;
    const node = columnRefs.current[focusStage];
    if (!node) return;
    node.scrollIntoView({
      behavior: reduceMotion ? 'auto' : 'smooth',
      block: 'nearest',
      inline: 'center',
    });
  }, [focusStage, viewMode, reduceMotion]);

  const selectedContact = useMemo(
    () => (selectedId ? items.find((c) => c.id === selectedId) ?? null : null),
    [items, selectedId],
  );
  const drawerRef = useRef<HTMLDivElement | null>(null);
  useFocusTrap(drawerRef, Boolean(selectedContact), () => setSelectedId(null));

  useEffect(() => {
    if (!selectedId) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSelectedId(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedId]);

  const emergencyIds = useMemo(() => new Set(emergencyContactIds ?? []), [emergencyContactIds]);
  const filtered = useMemo(
    () =>
      items.filter((contact) => {
        const matchesQuery = `${contact.full_name ?? ''} ${contact.phone_number ?? ''} ${contact.email ?? ''}`
          .toLocaleLowerCase()
          .includes(query.trim().toLocaleLowerCase());
        return (
          matchesQuery &&
          (stage === 'all' ||
            (stage === 'dire_escalated'
              ? emergencyIds.has(contact.id)
              : contact.pipeline_stage === stage)) &&
          (ai === 'all' || contact.ai_auto_reply_enabled === (ai === 'on'))
        );
      }),
    [items, query, stage, ai, emergencyIds],
  );

  const clear = () => {
    setQuery('');
    setStage('all');
    setAi('all');
  };

  const handleMoveStage = (contactId: string, nextStage: ContactRow['pipeline_stage']) => {
    const current = items.find((c) => c.id === contactId);
    if (!current || current.pipeline_stage === nextStage) return;
    const previousStage = current.pipeline_stage;
    setMoveError(null);
    setItems((prev) =>
      prev.map((c) => (c.id === contactId ? { ...c, pipeline_stage: nextStage } : c)),
    );
    if (previewHref) return;
    startTransition(async () => {
      const res = await moveCallerStageAction(contactId, nextStage);
      if (!res.ok) {
        setItems((prev) =>
          prev.map((c) => (c.id === contactId ? { ...c, pipeline_stage: previousStage } : c)),
        );
        setMoveError(res.error ?? t('Kunne ikke flytte kunden.', 'Could not move caller.'));
      }
    });
  };

  if (!items.length) {
    return (
      <Card>
        <EmptyState
          icon={<Users size={20} />}
          title={t('Ingen kunder endnu', 'No callers yet')}
          description={t(
            'Opret din første kunde for at komme i gang med samtaler og opfølgning.',
            'Create your first caller to start tracking conversations and follow-ups.',
          )}
          action={
            <Link href={previewHref ?? "/portal/leads/new"} className={buttonClass('primary')}>
              <Plus size={15} />
              {t('Opret kunde', 'Create caller')}
            </Link>
          }
        />
      </Card>
    );
  }

  return (
    <>
      <div data-guide="leads-board">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-1 pb-2.5 text-[12px] text-[var(--muted)]">
        <Term k="pipeline" />
        <Term k="lead" />
        <Term k="caller" />
      </div>
      <Card className="max-w-full overflow-hidden">
        <div className="table-toolbar flex-wrap">
          <div className="table-search" data-search>
            <Search size={16} aria-hidden />
            <label htmlFor={`${id}-search`} className="sr-only">
              {t('Søg blandt kunder', 'Search callers')}
            </label>
            <Input
              id={`${id}-search`}
              type="search"
              placeholder={t('Søg navn, telefon eller email…', 'Search name, phone or email…')}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
          <label htmlFor={`${id}-stage`} className="sr-only">
            {t('Filtrér på stadie', 'Filter by stage')}
          </label>
          <Select
            id={`${id}-stage`}
            value={stage}
            onChange={(event) => setStage(event.target.value)}
            className="w-auto min-w-[136px] shrink-0"
          >
            <option value="all">{t('Alle stadier', 'All stages')}</option>
            {STAGES.map(([value, da, en]) => (
              <option key={value} value={value}>
                {t(da, en)}
              </option>
            ))}
          </Select>
          <label htmlFor={`${id}-ai`} className="sr-only">
            {t('Filtrér på AI-svar', 'Filter by AI replies')}
          </label>
          <Select
            id={`${id}-ai`}
            value={ai}
            onChange={(event) => setAi(event.target.value)}
            className="w-auto min-w-[128px] shrink-0"
          >
            <option value="all">{t('Alt AI', 'All AI states')}</option>
            <option value="on">{t('AI slået til', 'AI enabled')}</option>
            <option value="paused">{t('AI sat på pause', 'AI paused')}</option>
          </Select>
          <div className="ml-auto flex items-center gap-1.5" role="group" aria-label={t('Visning', 'View mode')}>
            <button
              type="button"
              onClick={() => setViewMode('kanban')}
              aria-pressed={viewMode === 'kanban'}
              className={`${buttonClass(viewMode === 'kanban' ? 'primary' : 'ghost', 'sm')} min-h-[44px]`}
            >
              <Kanban size={15} aria-hidden />
              <span>{t('Kanban', 'Kanban')}</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              aria-pressed={viewMode === 'list'}
              className={`${buttonClass(viewMode === 'list' ? 'primary' : 'ghost', 'sm')} min-h-[44px]`}
            >
              <List size={15} aria-hidden />
              <span>{t('Liste', 'List')}</span>
            </button>
          </div>
        </div>

        {moveError ? (
          <p className="border-b border-[var(--line)] bg-[var(--surface-raised)] px-5 py-2.5 text-[12px] text-[var(--text)]" role="alert">
            {moveError}
          </p>
        ) : null}

        {filtered.length === 0 ? (
          <EmptyState
            compact
            icon={<SearchX size={20} />}
            title={t('Ingen matchende kunder', 'No matching callers')}
            description={t('Prøv en anden søgning, eller nulstil filtrene.', 'Try another search, or clear your filters.')}
            action={
              <button type="button" onClick={clear} className={`${buttonClass('secondary', 'sm')} min-h-[44px]`}>
                {t('Nulstil filtre', 'Clear filters')}
              </button>
            }
          />
        ) : viewMode === 'kanban' ? (
          <motion.div layoutScroll={!reduceMotion} className="overflow-x-auto p-4">
            <div className="grid min-w-[1320px] grid-cols-7 gap-3" aria-busy={isPending}>
              {STAGES.map(([stageKey, daLabel, enLabel]) => {
                const colItems = filtered.filter((c) => c.pipeline_stage === stageKey);
                const colValue = colItems.reduce((sum, c) => sum + (c.estimated_value_dkk || 0), 0);
                const isOver = dragOverStage === stageKey;
                const isFocused = focusStage === stageKey;
                return (
                  <section
                    key={stageKey}
                    ref={(node) => {
                      columnRefs.current[stageKey] = node;
                    }}
                    aria-label={t(daLabel, enLabel)}
                    data-stage={stageKey}
                    data-focused={isFocused ? 'true' : undefined}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOverStage(stageKey);
                    }}
                    onDragLeave={() => setDragOverStage((prev) => (prev === stageKey ? null : prev))}
                    onDrop={(e) => {
                      e.preventDefault();
                      const droppedId = e.dataTransfer.getData('text/plain') || draggedId;
                      setDragOverStage(null);
                      setDraggedId(null);
                      if (droppedId) handleMoveStage(droppedId, stageKey);
                    }}
                    className={`flex min-h-[320px] flex-col rounded-xl border p-2.5 transition-colors duration-200 ${
                      isOver
                        ? 'border-[var(--accent-primary)] bg-[var(--surface-raised)]'
                        : isFocused
                          ? 'border-[var(--accent-primary)] bg-[var(--surface-raised)] ring-1 ring-[var(--accent-primary)]'
                          : 'border-[var(--line)] bg-[var(--panel)]'
                    }`}
                  >
                    <header className="mb-2.5 flex items-center justify-between gap-2 border-b border-[var(--line)] pb-2">
                      <div className="min-w-0">
                        <p className="truncate text-[12px] font-semibold text-[var(--text)]">
                          {t(daLabel, enLabel)}
                        </p>
                        <p className="text-[11px] tabular-nums text-[var(--muted)]">
                          {dkk(colValue)} DKK
                        </p>
                      </div>
                      <Badge tone="neutral">{colItems.length}</Badge>
                    </header>
                    <div className="flex flex-1 flex-col gap-2">
                      {colItems.length === 0 ? (
                        <p className="py-6 text-center text-[11px] text-[var(--muted)]">
                          {t('Træk kunde hertil', 'Drop lead here')}
                        </p>
                      ) : (
                        colItems.map((contact) => {
                          const isSelected = selectedId === contact.id;
                          return (
                            <motion.article
                              key={contact.id}
                              layout={reduceMotion ? false : 'position'}
                              layoutId={reduceMotion ? undefined : `${id}-lead-${contact.id}`}
                              transition={springFor(reduceMotion, SPRING)}
                              draggable
                              onDragStart={(e) => {
                                setDraggedId(contact.id);
                                const dt = (e as unknown as React.DragEvent).dataTransfer;
                                if (dt) {
                                  dt.setData('text/plain', contact.id);
                                  dt.effectAllowed = 'move';
                                }
                              }}
                              onDragEnd={() => {
                                setDraggedId(null);
                                setDragOverStage(null);
                              }}
                              onClick={() => setSelectedId(contact.id)}
                              className={`cursor-pointer rounded-xl border p-3 transition-colors duration-200 ${
                                isSelected
                                  ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)]'
                                  : 'border-[var(--line)] bg-[var(--surface-raised)] hover:border-[var(--border-strong)]'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedId(contact.id);
                                  }}
                                  className="truncate text-left text-[12.5px] font-semibold text-[var(--text)] hover:underline"
                                >
                                  {contact.full_name || t('Unavngivet kunde', 'Unnamed caller')}
                                </button>
                                <span className="shrink-0 text-[11px] font-medium tabular-nums text-[var(--text-secondary)]">
                                  {dkk(contact.estimated_value_dkk)}
                                </span>
                              </div>
                              <p className="mt-1 truncate text-[11px] text-[var(--muted)]">
                                {contact.phone_number || contact.email || t('Ingen kontaktinfo', 'No contact info')}
                              </p>
                              {contact.phone_number ? (
                                <a
                                  href={`tel:${contact.phone_number}`}
                                  onClick={(e) => e.stopPropagation()}
                                  className="mt-2.5 flex min-h-[48px] w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--accent-line)] bg-[var(--accent-soft)] px-2.5 text-[12px] font-semibold text-[var(--accent-primary)] transition-opacity hover:opacity-90"
                                  aria-label={`${t('Ring til', 'Call')} ${contact.full_name || contact.phone_number}`}
                                >
                                  <Phone size={14} aria-hidden />
                                  <span>{t('Ring op', 'Call now')}</span>
                                </a>
                              ) : null}
                              <div className="mt-2 flex flex-col gap-2">
                                <div className="flex items-center justify-between gap-2">
                                  <Badge tone={contact.ai_auto_reply_enabled ? 'success' : 'warning'} dot>
                                    {contact.ai_auto_reply_enabled ? t('AI til', 'AI on') : t('Pauset', 'Paused')}
                                  </Badge>
                                </div>
                                <select
                                  aria-label={`${t('Flyt', 'Move')} ${contact.full_name || t('kunde', 'caller')}`}
                                  value={contact.pipeline_stage}
                                  onClick={(e) => e.stopPropagation()}
                                  onChange={(e) =>
                                    handleMoveStage(
                                      contact.id,
                                      e.target.value as ContactRow['pipeline_stage'],
                                    )
                                  }
                                  className="input h-12 min-h-[48px] w-full max-w-full appearance-none truncate px-2.5 py-1 pr-7 text-[11px] text-[var(--text)]"
                                >
                                  {STAGES.map(([optKey, optDa, optEn]) => (
                                    <option key={optKey} value={optKey}>
                                      {t(optDa, optEn)}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            </motion.article>
                          );
                        })
                      )}
                    </div>
                  </section>
                );
              })}
            </div>
          </motion.div>
        ) : (
          <div className="w-full max-w-full overflow-x-hidden sm:overflow-x-auto">
            <table className="data-table w-full max-w-full" aria-describedby={`${id}-count`}>
              <caption className="sr-only">
                {t('Kunder', 'Callers')}, {filtered.length} {t('matchende resultater', 'matching results')}
              </caption>
              <thead>
                <tr>
                  <th scope="col">{t('Kunde', 'Caller')}</th>
                  <th scope="col">{t('Stadie', 'Stage')}</th>
                  <th scope="col">{dict.labels.quality}</th>
                  <th scope="col" className="num">
                    {t('Værdi · DKK', 'Value · DKK')}
                  </th>
                  <th scope="col">{t('AI-svar', 'AI replies')}</th>
                  <th scope="col">
                    <span className="sr-only">{t('Åbn kunde', 'Open caller')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((contact) => (
                  <tr
                    key={contact.id}
                    onClick={() => setSelectedId(contact.id)}
                    className={`cursor-pointer transition-colors ${
                      selectedId === contact.id ? 'bg-[var(--accent-soft)]' : ''
                    }`}
                  >
                    <td className="min-w-0">
                      <div className="flex min-w-0 items-center gap-3">
                        <Avatar name={contact.full_name} size={36} />
                        <div className="min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedId(contact.id);
                            }}
                            className="block max-w-full truncate text-left text-[13px] font-medium hover:underline"
                          >
                            {contact.full_name || t('Unavngivet kunde', 'Unnamed caller')}
                          </button>
                          <p className="mt-0.5 truncate text-[11px] text-[var(--muted)]">
                            {contact.phone_number || contact.email || t('Ingen kontaktoplysninger', 'No contact details')}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td data-label={t('Stadie', 'Stage')}>
                      <StagePill stage={contact.pipeline_stage} danish={effectiveDanish} />
                    </td>
                    <td data-label={dict.labels.quality}>
                      <ScoreBar
                        score={contact.lead_score}
                        label={`${contact.lead_score} · ${dict.labels.leadQuality}`}
                      />
                    </td>
                    <td className="num font-medium" data-label={t('Værdi · DKK', 'Value · DKK')}>
                      {dkk(contact.estimated_value_dkk)}
                    </td>
                    <td data-label={t('AI-svar', 'AI replies')}>
                      <Badge tone={contact.ai_auto_reply_enabled ? 'success' : 'warning'} dot>
                        {contact.ai_auto_reply_enabled ? t('Slået til', 'Enabled') : t('Pauset', 'Paused')}
                      </Badge>
                    </td>
                    <td>
                      <div className="flex items-center justify-end gap-1.5">
                        {contact.phone_number ? (
                          <a
                            href={`tel:${contact.phone_number}`}
                            onClick={(e) => e.stopPropagation()}
                            className={`${buttonClass('secondary', 'sm')} min-h-[48px] min-w-[48px]`}
                            aria-label={`${t('Ring til', 'Call')} ${contact.full_name || contact.phone_number}`}
                          >
                            <Phone size={15} aria-hidden />
                          </a>
                        ) : null}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedId(contact.id);
                          }}
                          className={`${buttonClass('ghost', 'sm')} min-h-[48px]`}
                          aria-label={`${t('Åbn', 'Open')} ${contact.full_name || contact.phone_number}`}
                        >
                          <span className="hidden sm:inline">{t('Se sag', 'Preview')}</span>
                          <ArrowRight size={14} aria-hidden />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="table-footer">
          <span id={`${id}-count`} aria-live="polite">
            {filtered.length} {t('af', 'of')} {items.length} {t('indlæste kunder', 'loaded callers')}
          </span>
          {query || stage !== 'all' || ai !== 'all' ? (
            <button type="button" onClick={clear} className="font-medium text-[var(--text-secondary)] hover:underline">
              {t('Nulstil filtre', 'Clear filters')}
            </button>
          ) : (
            <span>{t('Klik på en kunde for hurtig visning · Værdi i DKK', 'Click any lead for quick preview · Value in DKK')}</span>
          )}
        </div>
        {items.length >= 200 ? (
          <p className="border-t border-[var(--line)] px-5 py-3 text-[12px] text-[var(--muted)]">
            {t('De 200 senest opdaterede kunder vises.', 'The 200 most recently updated callers are shown.')}
          </p>
        ) : null}
      </Card>
      </div>

      {/* Smooth right-side Lead Dossier Drawer — portaled to document.body so ancestor transforms never offset position:fixed */}
      {mounted ? createPortal(
      <AnimatePresence>
        {selectedContact ? (
          <div ref={drawerRef} tabIndex={-1} className="fixed inset-x-0 bottom-0 top-14 z-[80] flex h-[calc(100dvh-3.5rem)] justify-end lg:top-0 lg:h-dvh" role="dialog" aria-modal="true" aria-label={selectedContact.full_name || t('Kundedetaljer', 'Lead details')}>
            <motion.button
              type="button"
              tabIndex={-1}
              aria-label={t('Luk sidepanel', 'Close drawer')}
              className="drawer-backdrop absolute inset-0"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: reduceMotion ? 0 : 0.2 }}
              onClick={() => setSelectedId(null)}
            />
            <motion.aside
              initial={reduceMotion ? { opacity: 1 } : { x: '100%' }}
              animate={{ x: 0 }}
              exit={reduceMotion ? { opacity: 0 } : { x: '100%' }}
              transition={springFor(reduceMotion, SPRING_DRAWER)}
              className="drawer-panel relative z-10 flex h-full max-h-[calc(100dvh-3.5rem)] w-full max-w-[440px] flex-col overflow-hidden lg:max-h-dvh"
            >
              <header className="flex items-start justify-between gap-3 border-b border-[var(--line)] px-5 py-4">
                <div className="flex min-w-0 items-center gap-3">
                  <Avatar name={selectedContact.full_name} size={42} />
                  <div className="min-w-0">
                    <h2 className="truncate text-[16px] font-semibold tracking-[-0.02em] text-[var(--text)]">
                      {selectedContact.full_name || t('Unavngivet kunde', 'Unnamed caller')}
                    </h2>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <StagePill stage={selectedContact.pipeline_stage} danish={effectiveDanish} />
                      <Badge tone={selectedContact.ai_auto_reply_enabled ? 'success' : 'warning'} dot>
                        {selectedContact.ai_auto_reply_enabled ? t('AI aktiv', 'AI active') : t('AI pauset', 'AI paused')}
                      </Badge>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedId(null)}
                  aria-label={t('Luk', 'Close')}
                  className={buttonClass('ghost', 'sm', 'icon-button')}
                >
                  <X size={18} />
                </button>
              </header>

              <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5">
                {/* 1-tap primary actions */}
                <div className="grid grid-cols-2 gap-2.5">
                  {selectedContact.phone_number ? (
                    <a
                      href={`tel:${selectedContact.phone_number}`}
                      className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-[var(--accent-line)] bg-[var(--accent-soft)] px-3 text-[13px] font-semibold text-[var(--accent-primary)] transition-opacity hover:opacity-90"
                    >
                      <Phone size={15} aria-hidden />
                      <span>{t('Ring op nu', 'Call now')}</span>
                    </a>
                  ) : null}
                  <Link
                    href={previewQuoteHref ?? previewHref ?? `/portal/leads/${selectedContact.id}#quote-draft`}
                    onClick={() => setSelectedId(null)}
                    className={`flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-[var(--line)] bg-[var(--surface-raised)] px-3 text-[13px] font-medium text-[var(--text)] transition-colors hover:border-[var(--accent-primary)] ${
                      selectedContact.phone_number ? '' : 'col-span-2'
                    }`}
                  >
                    <FileText size={16} strokeWidth={1.5} className="text-[var(--accent-primary)]" aria-hidden />
                    <span>{t('Byg tilbud', 'Build quote')}</span>
                  </Link>
                </div>

                {!previewHref && (
                  <div className="flex flex-wrap gap-2">
                    <Link href={`/portal/leads/${selectedContact.id}#customer-conversation`} className={buttonClass('secondary', 'sm', 'min-h-11')}>
                      {t('Chat med kunden', 'Chat with customer')}
                    </Link>
                    <Link href={`/portal/chat?contactId=${selectedContact.id}`} className={buttonClass('secondary', 'sm', 'min-h-11')}>
                      {t('Spørg AI om kunden', 'Ask AI about this lead')}
                    </Link>
                  </div>
                )}

                {/* Key numbers */}
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-xl border border-[var(--line)] bg-[var(--surface-raised)] p-3.5">
                    <p className="text-[11px] text-[var(--muted)]">{t('Estimeret værdi', 'Estimated value')}</p>
                    <p className="mt-1 text-[18px] font-semibold tabular-nums text-[var(--text)]">
                      {dkk(selectedContact.estimated_value_dkk)} DKK
                    </p>
                  </div>
                  <div className="rounded-xl border border-[var(--line)] bg-[var(--surface-raised)] p-3.5">
                    <p className="text-[11px] text-[var(--muted)]">
                      {selectedContact.lead_score} · {dict.labels.leadQuality}
                    </p>
                    <div className="mt-2">
                      <ScoreBar
                        score={selectedContact.lead_score}
                        label={`${selectedContact.lead_score} · ${dict.labels.leadQuality}`}
                      />
                    </div>
                  </div>
                </div>

                {/* Contact info */}
                <div className="space-y-2 rounded-xl border border-[var(--line)] bg-[var(--surface-raised)] p-4">
                  <p className="text-[12px] font-medium text-[var(--muted)]">
                    {t('Kontaktinfo', 'Contact info')}
                  </p>
                  <div className="flex items-center gap-2.5 text-[13px] text-[var(--text)]">
                    <Phone size={15} strokeWidth={1.5} className="shrink-0 text-[var(--muted)]" aria-hidden />
                    <span>{selectedContact.phone_number || t('Intet telefonnummer', 'No phone number')}</span>
                  </div>
                  {selectedContact.email ? (
                    <div className="flex items-center gap-2.5 text-[13px] text-[var(--text)]">
                      <Mail size={15} strokeWidth={1.5} className="shrink-0 text-[var(--muted)]" aria-hidden />
                      <span className="truncate">{selectedContact.email}</span>
                    </div>
                  ) : null}
                </div>

                {/* Quick stage move */}
                <div className="space-y-2">
                  <label htmlFor="drawer-stage-select" className="block text-[12px] font-medium text-[var(--muted)]">
                    {t('Flyt i pipeline', 'Pipeline stage')}
                  </label>
                  <Select
                    id="drawer-stage-select"
                    value={selectedContact.pipeline_stage}
                    onChange={(e) =>
                      handleMoveStage(
                        selectedContact.id,
                        e.target.value as ContactRow['pipeline_stage'],
                      )
                    }
                    className="min-h-[44px]"
                  >
                    {STAGES.map(([optKey, optDa, optEn]) => (
                      <option key={optKey} value={optKey}>
                        {t(optDa, optEn)}
                      </option>
                    ))}
                  </Select>
                </div>

                {/* Shared call + chat memory */}
                <div className="space-y-2 rounded-xl border border-[var(--line)] bg-[var(--surface-raised)] p-4">
                  <div className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--muted)]">
                    <MessageSquare size={13} aria-hidden />
                    <span>{t('Opsummering fra opkald & chat', 'Call & chat dossier')}</span>
                  </div>
                  <p className="whitespace-pre-wrap text-[13px] leading-6 text-[var(--text-secondary)]">
                    <TranslatableText text={leadSummary(selectedContact.shared_memory_summary) ||
                      t(
                        'Ingen noter endnu. Så snart kunden ringer eller skriver, samles hele sagen her.',
                        'No notes yet. As soon as this customer calls or messages, their full dossier appears here.',
                      )} auto />
                  </p>
                </div>
              </div>

              <footer className="flex items-center justify-between gap-2 border-t border-[var(--line)] bg-[var(--surface-raised)] px-5 py-3.5">
                <button
                  type="button"
                  onClick={() => setSelectedId(null)}
                  className={buttonClass('ghost', 'sm')}
                >
                  {t('Luk', 'Close')}
                </button>
                <Link
                  href={previewHref ?? `/portal/leads/${selectedContact.id}`}
                  className={buttonClass('primary', 'sm')}
                >
                  <span>{previewHref ? t('Log ind for at åbne sager', 'Sign in to open cases') : t('Åbn fuld sag & tilbud', 'Open full case & offers')}</span>
                  <ExternalLink size={13} aria-hidden />
                </Link>
              </footer>
            </motion.aside>
          </div>
        ) : null}
      </AnimatePresence>,
      document.body,
      ) : null}
    </>
  );
}
