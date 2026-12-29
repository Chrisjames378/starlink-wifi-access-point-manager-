import { useState } from 'react';
import { createSkyLinkApi, SkyLinkApiError } from '../client/skylink-api';

const api = createSkyLinkApi();

function readRecoveryToken(): string {
  try {
    const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    if (params.get('type') !== 'recovery' || params.get('error')) return '';
    return params.get('access_token') ?? '';
  } catch {
    return '';
  }
}

export function PasswordResetView() {
  const [accessToken] = useState(readRecoveryToken);
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  async function submit() {
    setError('');
    setMessage('');
    if (!accessToken) {
      setError('This password-reset link is missing or invalid. Request a new recovery email.');
      return;
    }
    if (password.length < 8 || password.length > 1024) {
      setError('Choose a password with at least 8 characters.');
      return;
    }
    if (password !== confirmation) {
      setError('The passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      await api.resetCustomerPassword(accessToken, password);
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
      setPassword('');
      setConfirmation('');
      setMessage('Your password has been updated. You can now return to SkyLink and sign in.');
    } catch (cause) {
      setError(cause instanceof SkyLinkApiError ? cause.message : 'Password could not be updated. Request a new recovery email if the link has expired.');
    } finally {
      setBusy(false);
    }
  }

  return <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10 text-slate-900 dark:bg-[#06090F] dark:text-slate-100">
    <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-[#0D131F]">
      <div className="text-xs font-semibold uppercase tracking-widest text-sky-500">SkyLink secure account</div>
      <h1 className="mt-2 text-2xl font-semibold">Reset your password</h1>
      <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">Choose a new password for your customer account. Your recovery token stays in page memory and is sent only to the SkyLink server.</p>
      <label className="mt-5 block text-sm font-medium" htmlFor="new-password">New password</label>
      <input id="new-password" type="password" autoComplete="new-password" value={password} onChange={event => setPassword(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-sm dark:border-slate-700" minLength={8} maxLength={1024}/>
      <label className="mt-4 block text-sm font-medium" htmlFor="confirm-password">Confirm new password</label>
      <input id="confirm-password" type="password" autoComplete="new-password" value={confirmation} onChange={event => setConfirmation(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-sm dark:border-slate-700" minLength={8} maxLength={1024}/>
      <button type="button" disabled={busy || !accessToken || password.length < 8 || !confirmation} onClick={submit} className="mt-5 w-full rounded-lg bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{busy ? 'Updating password…' : 'Update password'}</button>
      {message && <p role="status" className="mt-4 rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 text-sm text-emerald-700 dark:text-emerald-300">{message}</p>}
      {error && <p role="alert" className="mt-4 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm text-amber-700 dark:text-amber-300">{error}</p>}
      {!accessToken && !error && <p className="mt-4 text-sm text-slate-500">Open the secure recovery link from your email, or request a new one from the SkyLink sign-in screen.</p>}
    </section>
  </main>;
}
