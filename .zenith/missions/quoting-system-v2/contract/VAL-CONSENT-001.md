# VAL-CONSENT-001: Explicit, optional quote follow-up opt-in

Surface: browser + API + PostgreSQL.

Needs: Quote consent form and a synthetic tenant/contact.

Behavior: A customer can request a quote with every consent box unchecked. SMS and WhatsApp grants each name the contractor, purpose and channel, and persist only after affirmative action.

Evidence: Mobile browser captures and API/DB observations for omitted, checked and mismatched channels. Save raw observations under `evidence/VAL-CONSENT-001/`.

Fail: A quote is contingent on consent, consent is prechecked, or an unchecked/different channel becomes authorized.

The grant scope also includes quote-reminder purpose and the normalized delivery endpoint used at consent time. A changed phone number requires a fresh grant. The form states how to withdraw for free before collection.

Bind the affirmative action to an authenticated session or a valid signed customer link and to current server-known identity, destination, and copy version. Direct requests with tampered scope, client-invented wording or a replay to another endpoint must fail.
