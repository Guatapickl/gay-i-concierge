"use client";

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { authHeader, currentUser, providerIds, setPassword } from '@/lib/firebase/authClient';
import { getRow, listRows, nowIso, payloadOf, ref } from '@/lib/firebase/db';
import { profileSavePayload } from '@/lib/profileSave';
import { limit, setDoc, where } from 'firebase/firestore';
import { Button, FormField, FormInput, FormTextarea, Alert, LoadingSpinner } from '@/components/ui';
import MyRsvps from '@/components/MyRsvps';
import { chosenName } from '@/lib/memberName';

export default function ProfilePage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string | null>(null);

  // Profile fields
  const [fullName, setFullName] = useState('');
  const [betaOptIn, setBetaOptIn] = useState(false);
  const [savedMessage, setSavedMessage] = useState('');
  const [originalEmailOptIn, setOriginalEmailOptIn] = useState(false);
  const [workingOn, setWorkingOn] = useState('');
  const [tools, setTools] = useState('');
  const [links, setLinks] = useState('');
  const [loadFailed, setLoadFailed] = useState(false);

  // Security
  const [providers, setProviders] = useState<string[]>([]);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwSaving, setPwSaving] = useState(false);
  const [pwMessage, setPwMessage] = useState<{ text: string; ok: boolean } | null>(null);

  // Alerts
  const [emailOptIn, setEmailOptIn] = useState(false);

  const invalidName = !!fullName.trim() && !chosenName(fullName);
  const canSave = !!userId && !invalidName && !saving;

  useEffect(() => {
    (async () => {
      const user = await currentUser();
      if (!user) { router.replace('/auth/sign-in'); return; }
      setUserId(user.uid);
      setUserEmail(user.email ?? null);
      const provs = providerIds(user).filter(Boolean);
      setProviders(provs.length ? provs : ['password']);

      // Load profile (auth-coupled user profile)
      const profileRow = await getRow<{
        full_name?: string | null;
        beta_opt_in?: boolean;
        working_on?: string;
        tools?: string;
        links?: string;
      }>('user_profiles', user.uid).catch(() => {
        // A failed read must never let a blank form overwrite saved fields.
        setLoadFailed(true);
        return null;
      });
      if (profileRow) {
        setFullName(profileRow.full_name ?? '');
        setBetaOptIn(!!profileRow.beta_opt_in);
        setWorkingOn(profileRow.working_on ?? '');
        setTools(profileRow.tools ?? '');
        setLinks(profileRow.links ?? '');
      }

      const [sub] = await listRows<{ email_opt_in?: boolean }>(
        'alerts_subscribers', where('user_id', '==', user.uid), limit(1),
      ).catch(() => []);
      if (sub) {setEmailOptIn(!!sub.email_opt_in);setOriginalEmailOptIn(!!sub.email_opt_in);}

      setLoading(false);
    })();
  }, [router]);

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userId || !canSave) return;
    setSaving(true);
    setError(null);
    setSavedMessage('');
    try {
      // Upsert user profile. Merge keeps created_at (written at sign-up or by
      // the backfill) and any other existing fields; the payload never sets it.
      await setDoc(ref('user_profiles', userId), payloadOf(profileSavePayload({
        userId,
        fullName,
        betaOptIn,
        workingOn,
        tools,
        links,
        email: userEmail,
        updatedAt: nowIso(),
      })), { merge: true });

      let preferenceMessage = '';
      if (userEmail && emailOptIn !== originalEmailOptIn) {
        const response = await fetch(emailOptIn ? '/api/alerts/subscribe' : '/api/alerts/unsubscribe', {
          method: 'POST', headers: {'Content-Type':'application/json', ...await authHeader()},
          body: JSON.stringify({email:userEmail,channels:['email']}),
        });
        if (!response.ok) {
          const body = await response.json().catch(()=>({}));
          throw new Error(body.error || 'Profile saved, but email preferences could not be updated. Please try again.');
        }
        preferenceMessage = ' Check your email to confirm your communication preference.';
      }
      setSavedMessage('Profile saved.' + preferenceMessage);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save profile.');
    } finally {
      setSaving(false);
    }
  };

  const savePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwMessage(null);
    if (newPassword.length < 8) {
      setPwMessage({ text: 'Password must be at least 8 characters.', ok: false });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwMessage({ text: 'Passwords do not match.', ok: false });
      return;
    }
    setPwSaving(true);
    try {
      await setPassword(newPassword);
    } catch (pwErr) {
      setPwSaving(false);
      setPwMessage({ text: pwErr instanceof Error ? pwErr.message : 'Could not update password.', ok: false });
      return;
    }
    setPwSaving(false);
    setNewPassword('');
    setConfirmPassword('');
    setProviders(prev => (prev.includes('password') ? prev : [...prev, 'password']));
    setPwMessage({ text: 'Password saved. You can now sign in with your email and password.', ok: true });
  };

  if (loadFailed) {
    return <Alert variant="error">We could not load your profile. Refresh the page to try again.</Alert>;
  }
  if (loading) {
    return <LoadingSpinner text="Loading profile..." className="mt-8" />;
  }

  return (
    <div className="max-w-2xl mx-auto">
      <p className="eyebrow mb-3">Account</p>
      <h1 className="page-heading mb-6">Your profile</h1>
      <p className="text-sm text-foreground-muted mb-6">
        Club members can see your display name and anything you share about your work, tools and links.
        Your account email stays private.
      </p>
      {savedMessage && <p role="status" className="card p-4 text-success mb-5">{savedMessage}</p>}
      {error && (
        <Alert variant="error" className="mb-4" onClose={() => setError(null)}>
          {error}
        </Alert>
      )}
      <form onSubmit={saveProfile} className="space-y-6">
        <section className="space-y-4">
          <FormInput label="Display name" autoComplete="nickname" value={fullName}
            onChange={e => setFullName(e.target.value)}
            error={invalidName ? 'Choose a name or nickname without an @ sign.' : undefined} />
          <FormField label="What I am working on" htmlFor="working-on">
            <FormTextarea id="working-on" value={workingOn} onChange={e => setWorkingOn(e.target.value)} />
          </FormField>
          <FormInput label="Tools I use" value={tools} onChange={e => setTools(e.target.value)} />
          <FormField label="Links" htmlFor="links">
            <FormTextarea id="links" value={links} onChange={e => setLinks(e.target.value)}
              aria-describedby="links-help" />
            <p id="links-help" className="text-xs text-foreground-muted">Put each web address on its own line.</p>
          </FormField>
        </section>

        <section>
          <h2 className="font-semibold mb-2">Communications</h2>
          <div className="space-y-2">
            <FormInput label="Email" value={userEmail ?? ''} disabled className="bg-surface-elevated" />
            <label className="flex items-center gap-2"><input type="checkbox" checked={emailOptIn} onChange={e => setEmailOptIn(e.target.checked)} /> Email updates</label>

            <p className="text-xs text-foreground-muted">Changes to email updates are confirmed by email. SMS updates are not available.</p>
          </div>
        </section>

        <section className="card p-5"><h2 className="font-semibold mb-3">Beta program</h2><label className="flex gap-3 items-start text-sm"><input type="checkbox" checked={betaOptIn} onChange={e=>setBetaOptIn(e.target.checked)}/>I am interested in testing VibeShift AI projects.</label><p className="text-xs text-foreground-muted mt-2">This saves your interest with your club profile. It does not subscribe you to marketing emails.</p></section>
        <Button type="submit" disabled={!canSave} variant="primary">
          {saving ? 'Saving…' : 'Save Profile'}
        </Button>
      </form>

      <section className="mt-8 card p-5 space-y-3">
        <h2 className="font-semibold">Sign-in &amp; password</h2>
        <p className="text-xs text-foreground-muted">
          You currently sign in with: {providers.map(pv => (pv === 'password' ? 'email + password / magic link' : pv === 'emailLink' ? 'magic link' : pv === 'google.com' ? 'google' : pv)).join(', ')}.
          {!providers.includes('password') && ' Set a password below to also sign in without Google or a magic link.'}
        </p>
        <form onSubmit={savePassword} className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <FormInput
            type="password"
            value={newPassword}
            onChange={e => setNewPassword(e.target.value)}
            placeholder="New password (8+ characters)"
            minLength={8}
            autoComplete="new-password"
          />
          <FormInput
            type="password"
            value={confirmPassword}
            onChange={e => setConfirmPassword(e.target.value)}
            placeholder="Confirm new password"
            minLength={8}
            autoComplete="new-password"
          />
          <div className="md:col-span-2 flex items-center gap-3">
            <Button type="submit" variant="outline" disabled={pwSaving || !newPassword}>
              {pwSaving ? 'Saving…' : providers.includes('password') ? 'Change password' : 'Set password'}
            </Button>
            {pwMessage && (
              <span className={`text-sm ${pwMessage.ok ? 'text-success' : 'text-danger'}`}>{pwMessage.text}</span>
            )}
          </div>
        </form>
      </section>

      <section className="card p-5 mt-8"><h2 className="section-heading mb-2">Account help</h2><p className="text-sm text-foreground-muted">For an email change, data export, account deletion, or other help, <a className="text-primary underline" href="mailto:praxis+gayiclub@vibeshiftai.com">contact support</a>. Account changes are reviewed by a person.</p></section>
      <div className="mt-8">
        <MyRsvps />
      </div>
    </div>
  );
}
