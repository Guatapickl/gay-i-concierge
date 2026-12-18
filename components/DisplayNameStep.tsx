'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { User } from 'firebase/auth';
import { runTransaction, serverTimestamp } from 'firebase/firestore';
import { signOut } from '@/lib/firebase/authClient';
import { db } from '@/lib/firebase/client';
import { ref } from '@/lib/firebase/db';
import { chosenName } from '@/lib/memberName';
import { Alert, Button, FormInput, LoadingSpinner } from '@/components/ui';

type Step = { kind: 'required' | 'optional'; suggestion: string } | { kind: 'done' };

function checkName(user: User): Promise<Step> {
  const profile = ref('user_profiles', user.uid);
  return runTransaction(db, async tx => {
    const data = (await tx.get(profile)).data();
    if (!data || data.name_step === 'required') {
      return { kind: 'required', suggestion: chosenName(data?.full_name ?? user.displayName) ?? '' };
    }
    if (chosenName(data.full_name) || data.name_step) return { kind: 'done' };

    // D16 and plan section 6: claim the single invitation on the profile.
    // A reload, another tab or another device must not show it again.
    tx.update(profile, { name_step: 'prompted' });
    return { kind: 'optional', suggestion: '' };
  });
}

async function saveName(user: User, name: string) {
  const profile = ref('user_profiles', user.uid);
  await runTransaction(db, async tx => {
    const data = (await tx.get(profile)).data();
    // A newer choice in another tab wins over this stale prompt.
    if (data && data.name_step !== 'required' && chosenName(data.full_name)) return;
    const fields = { full_name: name, name_step: 'complete', updated_at: serverTimestamp() };
    if (data) {
      tx.update(profile, fields);
    } else {
      // Session creation is best effort. Recover if its initial profile write failed.
      const created = user.metadata.creationTime;
      tx.set(profile, { ...fields, id: user.uid, created_at: created ? new Date(created) : serverTimestamp() });
    }
  });
}

/** Keyed by account in AppLayout. Leave the destination, including its query, in place. */
export default function DisplayNameStep({ user, children }: { user: User; children: ReactNode }) {
  const check = useRef<Promise<Step> | null>(null);
  const [step, setStep] = useState<Step | null>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const validName = chosenName(name);

  useEffect(() => {
    let active = true;
    // Share the claim when React replays a mount effect.
    check.current ??= checkName(user);
    check.current.then(result => {
      if (!active) return;
      if (result.kind !== 'done') setName(result.suggestion);
      setStep(result);
    }, () => {
      if (active) setError('We could not load your profile. Please try again.');
    });
    return () => { active = false; };
  }, [user]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!validName || saving) return;
    setSaving(true);
    setError('');
    try {
      await saveName(user, validName);
      setStep({ kind: 'done' });
    } catch {
      setError('We could not save your name. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  if (step?.kind === 'done') return children;
  if (!step && !error) return <LoadingSpinner text="Loading your profile…" className="mt-8" />;

  return (
    <main className="min-h-screen grid place-items-center p-6">
      <div className="w-full max-w-md card-elevated p-6 space-y-6">
        <p className="eyebrow">Gay I Club</p>
        {step && (
          <form onSubmit={submit} className="space-y-4">
            <h1 className="section-heading">What should we call you?</h1>
            <p className="text-sm text-foreground-muted">
              Club members will see this name in the directory and on your posts.
              A nickname is fine. You can change it in your profile.
            </p>
            <FormInput label="Display name" autoComplete="nickname" value={name} required
              onChange={e => setName(e.target.value)} disabled={saving}
              error={name && !validName ? 'Choose a name or nickname without an @ sign.' : undefined} />
            <Button type="submit" fullWidth disabled={!validName || saving}>
              {saving ? 'Saving…' : 'Save and continue'}
            </Button>
            {step.kind === 'optional' && (
              <Button type="button" fullWidth variant="secondary" disabled={saving}
                onClick={() => setStep({ kind: 'done' })}>Skip for now</Button>
            )}
          </form>
        )}
        {error && <Alert variant="error">{error}</Alert>}
        {!step && <Button onClick={() => window.location.reload()}>Try again</Button>}
        <Button variant="ghost" disabled={saving} onClick={async () => {
          await signOut();
          window.location.replace('/auth/sign-in');
        }}>Sign out</Button>
      </div>
    </main>
  );
}
