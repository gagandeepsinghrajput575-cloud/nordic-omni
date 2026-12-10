# VAL-QUOTE-001: Template A on automated price indications

Surface: quote and chat API + voice tool.

Needs: Applicable Template A source and real entry points.

Behavior: Each automated consumer indication uses approved non-binding Danish wording, states only an explicit reviewed formal offer can bind the contractor, and has no acceptance action or silence transition.

Evidence: Actual web quote/chat payloads and synthetic voice output including fallback and customer acceptance intent. Save raw observations under `evidence/VAL-QUOTE-001/`.

Fail: A surface emits a binding offer, generic label without Template A, or allows a customer reply to create a contract.

Assert actual Skabelon A from the Danish source: AI-generated provisional indication, basis/exclusions, explicit §9 sentences 2–3 waiver for consumer response and contractor silence, formal approval required. Exercise structured and fallback web/chat/voice and media preliminary quotes.
