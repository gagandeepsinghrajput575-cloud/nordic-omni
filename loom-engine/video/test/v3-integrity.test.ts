import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildMasterWordCues } from '../src/timeline/wordSync';
import { buildV3Beats } from '../src/scenes/MasterV3';

const VIDEO_ROOT = resolve(import.meta.dirname, '..');

test('timeline_words.json has monotonic Whisper word timestamps', () => {
  const raw = JSON.parse(readFileSync(resolve(VIDEO_ROOT, 'public/timeline_words.json'), 'utf8'));
  assert.ok(Array.isArray(raw.words) && raw.words.length > 800, 'Expected > 800 transcribed words');
  for (let i = 0; i < raw.words.length; i += 1) {
    const w = raw.words[i];
    assert.equal(typeof w.startSec, 'number');
    assert.equal(typeof w.endSec, 'number');
    assert.ok(w.endSec >= w.startSec, `Word ${i} (${w.word}) has endSec < startSec`);
    if (i > 0) {
      assert.ok(w.startSec >= raw.words[i - 1].startSec - 0.05, `Non-monotonic word at ${i}`);
    }
  }
});

test('buildMasterWordCues resolves every spoken anchor chronologically', () => {
  const cues = buildMasterWordCues();
  assert.ok(cues.googleHook > 4 && cues.googleHook < 10);
  assert.ok(cues.proofPhotos < cues.proofReviews && cues.proofReviews < cues.proofResponsive);
  assert.ok(cues.evening1915 > 38 && cues.evening1915 < 43);
  assert.ok(cues.morning1100 > 49 && cues.morning1100 < 54);
  assert.ok(cues.van40Min > 92 && cues.van40Min < 97);
  assert.ok(cues.siteAt4 < cues.kitchenAt8);
  assert.ok(cues.tapMic > 230 && cues.tapMic < 240);
});

test('buildV3Beats forms a contiguous 290.17s beat sequence with all 3 speaker modes', () => {
  const beats = buildV3Beats('Heide ApS');
  assert.ok(beats.length >= 20, `Expected >= 20 beats, got ${beats.length}`);
  assert.equal(beats[0].startSec, 0);
  assert.ok(Math.abs(beats[beats.length - 1].endSec - 290.17) < 0.05);

  const modes = new Set<string>();
  for (let i = 0; i < beats.length; i += 1) {
    assert.ok(beats[i].endSec > beats[i].startSec, `Beat ${beats[i].id} invalid duration`);
    modes.add(beats[i].speakerMode);
    if (i > 0) {
      assert.equal(
        beats[i].startSec,
        beats[i - 1].endSec,
        `Gap/overlap between ${beats[i - 1].id} and ${beats[i].id}`,
      );
    }
  }
  assert.ok(modes.has('HIDDEN_STORY'));
  assert.ok(modes.has('A_ROLL_RETURN'));
  assert.ok(modes.has('LOOM_BUBBLE_MACRO_UI'));
});

test('audio, voiceover, 8 story illustrations, and customized prospect UI assets exist on disk', () => {
  const required = [
    'public/stories/00_fieldbook_closed.png',
    'public/stories/00_fieldbook_open.png',
    'public/stories/01_homeowner_search.png',
    'public/stories/02_evening_1915.png',
    'public/stories/03_onsite_1100.png',
    'public/stories/04_van_drive_40min.png',
    'public/stories/05_kitchen_2000.png',
    'public/stories/06_finished_extension.png',
    'public/video/Scalix_Elite_Master_Edited.mp4',
    'public/audio/calm_documentary_bed.wav',
    'public/audio/sfx_card_slide.wav',
    'public/audio/sfx_phone_buzz.wav',
    'public/audio/sfx_sub_whoosh.wav',
    'public/audio/sfx_ui_click.wav',
    'public/prospect/heide-aps/app-ui/inbox.png',
    'public/prospect/heide-aps/app-ui/receptionist_toggle.png',
    'public/prospect/heide-aps/app-ui/draft_quote_vat.png',
    'public/prospect/heide-aps/app-ui/gbp_upload.png',
    'public/prospect/heide-aps/app-ui/ai_assistant.png',
  ];
  for (const rel of required) {
    assert.ok(existsSync(resolve(VIDEO_ROOT, rel)), `Missing required asset: ${rel}`);
  }
});
