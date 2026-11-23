import assert from 'node:assert/strict';
import test from 'node:test';
import { localReceptionistReply } from '../src/lib/ai/fallback';

test('local receptionist gives the workspace hours for a Saturday clinic', () => {
  const context: Parameters<typeof localReceptionistReply>[1] = {
    workspace: { id: 'clinic', slug: 'clinic', name: 'Clinic', kind: 'client', industry: 'clinic', city: '', timezone: 'Europe/Copenhagen', defaultLanguage: 'en', agentName: '', voiceModel: '', greetingDa: '', greetingEn: '', escalationPhone: '', digestEnabled: false, createdAt: new Date() },
    hours: [{ id: 'sat', workspaceId: 'clinic', dayOfWeek: 6, openTime: '09:30', closeTime: '13:45', closed: false }],
    language: 'en', history: [], knowledge: [],
  };
  const answer = localReceptionistReply('What are your opening hours?', context);
  assert.match(answer.text, /Saturday.*09:30.*13:45/);
});
