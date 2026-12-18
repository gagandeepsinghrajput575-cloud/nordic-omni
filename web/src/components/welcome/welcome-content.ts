/**
 * Copy and structure for the final pieces, as plain data.
 *
 * Kept out of the components for two reasons:
 *
 *  1. The test runner uses the classic JSX transform, so a `.tsx` module cannot
 *     be imported without React in scope. A plain `.ts` module is testable as a
 *     pure value, which is what the assertions actually want to check.
 *  2. The assurance claims are the most reviewable strings on the page. One
 *     place to correct them is better than four JSX blocks.
 *
 * On the claims themselves: the cards state only what is true of the current
 * deployment - EU storage on Google Cloud, GDPR-minded handling, TLS plus
 * at-rest disk encryption, and the nightly database backup. No certification
 * or uptime SLA is claimed.
 */

export interface NavLink {
  href: string;
  label: string;
}

export const NAV_LINKS: ReadonlyArray<NavLink> = [
  { href: '/showcase', label: 'Produkt' },
  { href: '/agency/webhooks', label: 'Udviklere' },
  { href: '/login', label: 'Priser' },
];

/** Scroll distance, in px, past which the nav border appears. */
export const BORDER_REVEAL_PX = 20;

// -----------------------------------------------------------------------------
// Enterprise assurance
// -----------------------------------------------------------------------------

export type AssuranceGlyphId = 'shield' | 'pin' | 'pulse' | 'lock';

export interface AssuranceCard {
  id: string;
  title: string;
  body: string;
  badge: string;
  glyph: AssuranceGlyphId;
}

export const ASSURANCES: ReadonlyArray<AssuranceCard> = [
  {
    id: 'eu-hosting',
    title: 'EU-datalagring',
    body: 'Kundedata og dokumenter opbevares i EU hos Google Cloud (europe-west1).',
    badge: 'EU-region',
    glyph: 'pin',
  },
  {
    id: 'gdpr',
    title: 'GDPR & databeskyttelse',
    body: 'Kun de data vi har brug for, med slettefrister og eksport på anmodning.',
    badge: 'GDPR',
    glyph: 'shield',
  },
  {
    id: 'encryption',
    title: 'Krypteret hele vejen',
    body: 'HTTPS under transport og krypteret lager på Google Clouds infrastruktur.',
    badge: 'Kryptering',
    glyph: 'lock',
  },
  {
    id: 'backup',
    title: 'Daglig sikkerhedskopi',
    body: 'Overvåget drift med natlig backup af databasen.',
    badge: 'Backup',
    glyph: 'pulse',
  },
];

// -----------------------------------------------------------------------------
// Footer
// -----------------------------------------------------------------------------

export interface FooterColumn {
  title: string;
  links: ReadonlyArray<{ href: string; label: string }>;
}

export const FOOTER_COLUMNS: ReadonlyArray<FooterColumn> = [
  {
    title: 'Produkt',
    links: [
      { href: '/showcase', label: 'Reception' },
      { href: '/showcase', label: 'Opkald' },
      { href: '/showcase', label: 'Booking' },
    ],
  },
  {
    title: 'Udviklere',
    links: [
      { href: '/agency/webhooks', label: 'Inbound webhook' },
      { href: '/agency/webhooks', label: 'Vision AI' },
      { href: '/api/v1/agency/webhook', label: 'API-reference' },
    ],
  },
  {
    title: 'Virksomhed',
    links: [
      { href: '/welcome', label: 'Om os' },
      { href: '/welcome', label: 'Kontakt' },
      { href: '/welcome', label: 'Karriere' },
    ],
  },
  {
    title: 'Jura',
    links: [
      { href: '/welcome', label: 'Privatlivspolitik' },
      { href: '/welcome', label: 'Vilkår' },
      { href: '/welcome', label: 'Databehandleraftale' },
    ],
  },
];
