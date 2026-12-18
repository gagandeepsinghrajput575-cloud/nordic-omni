import { redirect } from 'next/navigation';

/** Webhook configuration lives inside each client workspace. */
export default function AgencyWebhooksRedirect() {
  redirect('/agency/clients');
}
