import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  CustomerJourneyTheater,
  TheaterBoundary,
  beatAt,
  phoneRowAt,
  sceneAt,
} from '../src/components/portal/CustomerJourneyTheater';
import { CustomerJourneyVideoStage } from '../src/components/portal/CustomerJourneyVideoStage';
import {
  PHONE_LAYOUT_QUERY,
  phoneLayoutSnapshot,
  subscribePhoneLayout,
} from '../src/components/portal/usePhoneLayout';

// Next injects the automatic JSX runtime; tsx compiles these sources with the
// classic runtime, so give the classic runtime its global React.
(globalThis as { React?: typeof React }).React = React;

const theaterProps = {
  tenantName: 'Dansk Byg',
  tenantSlug: 'dansk-byg',
  isDanish: true,
  onClose: () => {},
  onSwitchToOwner: () => {},
};

test('the theater boundary wraps the whole theater body, not only the stage', () => {
  const html = renderToStaticMarkup(React.createElement(CustomerJourneyTheater, theaterProps));
  const boundary = html.indexOf('data-theater-boundary');
  const header = html.indexOf('<header');
  const footer = html.indexOf('<footer');
  const stage = html.indexOf('data-story-stage');
  assert.ok(boundary >= 0, 'boundary marker is rendered');
  assert.ok(header > boundary, 'header is inside the boundary');
  assert.ok(footer > header, 'footer is rendered');
  assert.ok(stage > boundary && stage < footer, 'stage is inside the boundary');
});

test('theater boundary fallback offers retry, next and close without error details', () => {
  const labels = { title: 'Guiden kunne ikke vises', description: 'Prøv igen.', retry: 'Prøv igen', next: 'Næste', close: 'Luk' };
  const boundary = new TheaterBoundary({ position: 2, labels, onClose: () => {}, onNext: () => {}, children: null });
  boundary.state = { ...boundary.state, failed: true };
  const html = renderToStaticMarkup(boundary.render());
  assert.match(html, /Prøv igen/);
  assert.match(html, /Næste/);
  assert.match(html, /Luk/);
  assert.doesNotMatch(html, /stack|Error:|undefined/);
});

test('a new position clears a failed boundary so Next recovers the guide', () => {
  assert.deepEqual(TheaterBoundary.getDerivedStateFromError(), { failed: true });
  const failedState = { position: 3, failed: true, generation: 2 };
  assert.deepEqual(
    TheaterBoundary.getDerivedStateFromProps({ position: 4 }, failedState),
    { position: 4, failed: false },
  );
  assert.equal(TheaterBoundary.getDerivedStateFromProps({ position: 3 }, failedState), null);
});

test('out-of-range scene and beat inputs resolve to safe fallbacks', () => {
  const scenes = [
    { id: 'a', shortLabel: 'A', headline: 'A', beats: [{ step: '01', label: 'first' }], benefits: [], beatDurationMs: 1 },
    { id: 'b', shortLabel: 'B', headline: 'B', beats: [{ step: '01', label: 'other' }], benefits: [], beatDurationMs: 1 },
  ] as never;
  assert.equal(sceneAt(scenes, 99).shortLabel, 'A');
  assert.equal(sceneAt(scenes, -3).shortLabel, 'A');
  assert.equal(beatAt(scenes[0], 99).label, 'first');
  assert.equal(beatAt(scenes[0], -1).label, 'first');
  assert.equal(phoneRowAt(undefined, 4, 2, 'fallback'), 'fallback');
  assert.equal(phoneRowAt([['title', 'one']], 4, 2, 'fallback'), 'fallback');
});

test('the video stage renders instead of throwing for out-of-range beats and scene ids', () => {
  for (const sceneId of ['discovery', 'pickup', 'sms_projects', 'quote_priority', 'lead_to_booked', 'review_popup', 'unknown']) {
    const html = renderToStaticMarkup(React.createElement(CustomerJourneyVideoStage, {
      sceneId: sceneId as never,
      beat: 9 as never,
      direction: 1,
      playing: false,
      tenantName: 'Dansk Byg',
      tenantSlug: 'dansk-byg',
      isDanish: true,
    }));
    assert.equal(typeof html, 'string');
  }
});

test('phone layout subscribes through legacy addListener when addEventListener is missing', () => {
  const scope = globalThis as { window?: unknown };
  const original = scope.window;
  try {
    const listeners = new Set<() => void>();
    const media = {
      matches: true,
      media: PHONE_LAYOUT_QUERY,
      addListener: (fn: () => void) => listeners.add(fn),
      removeListener: (fn: () => void) => listeners.delete(fn),
    };
    let queried = '';
    scope.window = { matchMedia: (query: string) => { queried = query; return media; } };

    assert.equal(phoneLayoutSnapshot(), true);
    const unsubscribe = subscribePhoneLayout(() => {});
    assert.equal(queried, PHONE_LAYOUT_QUERY);
    assert.equal(listeners.size, 1);
    unsubscribe();
    assert.equal(listeners.size, 0);
  } finally {
    if (original === undefined) delete scope.window;
    else scope.window = original;
  }
});

test('phone layout degrades to desktop when window or matchMedia is missing', () => {
  const scope = globalThis as { window?: unknown };
  const original = scope.window;
  try {
    scope.window = undefined;
    assert.equal(phoneLayoutSnapshot(), false);
    subscribePhoneLayout(() => {})();

    scope.window = {};
    assert.equal(phoneLayoutSnapshot(), false);
    const unsubscribe = subscribePhoneLayout(() => {});
    assert.equal(typeof unsubscribe, 'function');
    unsubscribe();
  } finally {
    if (original === undefined) delete scope.window;
    else scope.window = original;
  }
});

test('phone layout uses addEventListener and removes the same listener', () => {
  const scope = globalThis as { window?: unknown };
  const original = scope.window;
  try {
    const added = new Set<() => void>();
    const removed = new Set<() => void>();
    const media = {
      matches: false,
      addEventListener: (_type: string, fn: () => void) => added.add(fn),
      removeEventListener: (_type: string, fn: () => void) => removed.add(fn),
    };
    scope.window = { matchMedia: () => media };
    const unsubscribe = subscribePhoneLayout(() => {});
    assert.equal(added.size, 1);
    unsubscribe();
    assert.equal(removed.size, 1);
    assert.deepEqual([...removed], [...added]);
  } finally {
    if (original === undefined) delete scope.window;
    else scope.window = original;
  }
});
