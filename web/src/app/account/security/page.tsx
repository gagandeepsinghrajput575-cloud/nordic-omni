import { redirect } from 'next/navigation';
import { Fingerprint } from 'lucide-react';
import { getSession } from '@/lib/auth/session';
import { listPasskeys } from '@/lib/auth/passkey';
import { googleConfigured } from '@/lib/auth/google-oauth';
import { BrandLockup } from '@/components/ui/BrandMark';
import { Card, CardHeader } from '@/components/ui/core';
import { PasskeyManager } from './PasskeyManager';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Security' };

export default async function SecurityPage() {
  const session = await getSession();
  if (!session) redirect('/login');
  const passkeys = await listPasskeys(session.userId);

  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center px-5 py-12">
      <div className="mb-8">
        <BrandLockup eyebrow="Your private workspace" />
      </div>
      <Card>
        <CardHeader
          title="Sign-in & security"
          hint="Fingerprint sign-in and connected accounts."
          action={<Fingerprint size={18} className="text-[var(--accent-primary)]" aria-hidden />}
        />
        <div className="p-6 sm:p-8">
          <PasskeyManager
            initial={passkeys}
            googleConfigured={googleConfigured()}
            email={session.email}
          />
        </div>
      </Card>
    </main>
  );
}
