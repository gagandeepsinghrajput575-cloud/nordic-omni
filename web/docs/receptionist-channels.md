# Receptionist channel integration

The website widget, public chat, and agency inbound gateway run the same text intake handler. It reads business knowledge, recent messages, and the verified customer's project state. It writes replies and scope updates against the same contact and applies the same pricing, visit, and escalation rules. Voice uses the same workspace knowledge and reads the contact's messages after identity is established.

## Provider connection

The inbound gateway is `POST /api/v1/agency/webhook`. Use a tenant-scoped agency integration key. Connect each provider in the integration workflow, validate provider notifications there, and map verified inbound customer messages to `inbound_customer_message`.

| Provider | Gateway platform | Sender identity |
|---|---|---|
| SMS | `sms` | Provider sender number or stable sender ID |
| Email | `email` | Canonical sender mailbox or stable sender ID |
| WhatsApp | `whatsapp` | Provider sender ID |
| Facebook Messenger | `messenger` | Provider sender ID scoped to the receiving page |
| Instagram | `instagram` | Provider sender ID scoped to the receiving account |
| Website widget | Direct widget endpoint | Widget visitor session and verified reconnect link |

Send `tenantId`, `platform`, `externalAccountId` (the receiving number, inbox, page, or account), `externalUserId` or `senderPhone`, and `message`. Use stable provider identifiers across retries and follow-up messages. Set `language` to `en` or `da` when known. Send `projectId` only for the same verified contact and project. Use an owner-issued `verifyToken` only when the sender has been independently verified against that contact. A matching phone number, display name, or self-reported email does not authorize merging histories.

For signed requests, use the gateway's existing timestamp signature and a stable delivery receipt ID. Deliver a non-empty `data.reply` back via the originating provider. When `data.handedOver` is true, send the enquiry to the operator queue and leave the automatic reply off. Preserve delivery status in the integration and retry outbound delivery from the saved result. The gateway returns a reply for the integration to deliver. Connecting provider accounts and routing replies is separate from the app's in-memory SMS simulator.

## Preview memory

Apply `0043_prospect_receptionist_memory.sql` after the previous migrations and run the updated LiveKit worker. Start voice and message tests from the same verified demo session. The worker saves a structured note containing the latest sample scope and refusal topics, and uses it when the next test starts. Preview sessions do not attach to live customer records. Existing voice proof cards continue to use their separate call observations.

## Sign-off

Use a controlled inbox or number for each provider. Start an enquiry, verify the same customer on another channel, correct the scope, and transfer to staff. Verify delivery at the destination, the saved records, and the refusal state. Repeat with another workspace and a shared phone number. Test replay after a provider retry, including outbound recovery. For the demo, start with a voice or text test and then open the other mode from the same session. Verify that the receptionist recalls the latest sample details without requesting them again.
