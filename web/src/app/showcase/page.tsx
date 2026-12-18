import { redirect } from 'next/navigation';

/** There is no showcase index: links to /showcase open the live demo. */
export default function ShowcaseIndexPage() {
  redirect('/showcase/dansk-byg');
}
