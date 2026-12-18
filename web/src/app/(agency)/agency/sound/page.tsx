import { redirect } from 'next/navigation';

/** No standalone sound page: the sound library is part of the workspace tools. */
export default function AgencySoundRedirect() {
  redirect('/agency');
}
