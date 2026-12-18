export type GreetingKey = 'morning' | 'afternoon' | 'evening' | 'night';

export interface Greeting {
  key: GreetingKey;
  emoji: string;
  salutation: string;
  text: string;
}

const EMOJI: Record<GreetingKey, string> = {
  morning: '☀️',
  afternoon: '🌤️',
  evening: '🌇',
  night: '🌙',
};

const SALUTATION = {
  da: {
    morning: 'God morgen',
    afternoon: 'God eftermiddag',
    evening: 'God aften',
    night: 'Godnat',
  },
  en: {
    morning: 'Good morning',
    afternoon: 'Good afternoon',
    evening: 'Good evening',
    night: 'Good night',
  },
} satisfies Record<'da' | 'en', Record<GreetingKey, string>>;

/**
 * Morning 05–11, afternoon 12–16, evening 17–21, night 22–04.
 * Shared by the Today overview and, later, the assistant.
 */
export function greetingKeyFor(date: Date, timeZone?: string): GreetingKey {
  const hour = timeZone
    ? Number(
        new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone }).format(date),
      )
    : date.getHours();
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 17) return 'afternoon';
  if (hour >= 17 && hour < 22) return 'evening';
  return 'night';
}

function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? '';
}

export function greetingFor(
  date: Date,
  locale: 'da' | 'en',
  name?: string | null,
  timeZone?: string,
): Greeting {
  const key = greetingKeyFor(date, timeZone);
  const salutation = SALUTATION[locale][key];
  const short = name ? firstName(name) : '';
  return {
    key,
    emoji: EMOJI[key],
    salutation,
    text: short ? `${salutation}, ${short} ${EMOJI[key]}` : `${salutation} ${EMOJI[key]}`,
  };
}
