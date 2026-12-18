import { redirect } from 'next/navigation';

/** Telephony controls live inside each client workspace. */
export default function AgencyTelephonyRedirect() {
  redirect('/agency');
}
