'use client';

import { useEffect } from 'react';
import Link from 'next/link';

// Errors that leave React's DOM tree inconsistent (browser translation or an
// extension mutating the page) or that mean the JS bundle is stale cannot be
// fixed by a React re-render, only by a full reload.
const NEEDS_RELOAD = /insertBefore|removeChild|not a child of this node|ChunkLoadError|Loading chunk|Failed to fetch dynamically imported module/i;

const RECOVERY_KEY = 'gp_last_auto_reload';

function canAutoReload() {
  try {
    const last = Number(sessionStorage.getItem(RECOVERY_KEY) || 0);
    if (Date.now() - last < 15000) return false; // already tried moments ago: don't loop
    sessionStorage.setItem(RECOVERY_KEY, String(Date.now()));
    return true;
  } catch {
    return false;
  }
}

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const needsReload = NEEDS_RELOAD.test(error.message || '');

  useEffect(() => {
    console.error('GoldenPrime client error:', error);
    // Recover automatically, at most once per 15s so a persistent error still shows this page.
    if (needsReload && canAutoReload()) window.location.reload();
  }, [error, needsReload]);

  const retry = () => {
    if (needsReload) window.location.reload();
    else reset();
  };

  return (
    <main className="min-h-screen bg-zinc-950 text-white flex items-center justify-center px-6 py-12">
      <div className="w-full max-w-md text-center">
        <div className="w-14 h-14 rounded-full bg-gold-500/10 border border-gold-500/25 flex items-center justify-center mx-auto mb-6 text-gold-400 text-2xl">
          !
        </div>
        <h1 className="text-xl font-bold mb-2">Something went wrong</h1>
        <p className="text-sm text-zinc-400 mb-6 leading-relaxed">
          We couldn&apos;t load this page. Please try again — if the problem continues, close this tab and reopen the site.
        </p>
        {error.message && (
          <p className="mb-6 text-[11px] text-zinc-500 font-mono break-words bg-white/[0.03] border border-white/[0.06] rounded-lg p-3">
            {error.message}
          </p>
        )}
        <div className="flex flex-col sm:flex-row gap-3 justify-center">
          <button
            onClick={retry}
            className="bg-gold-500 text-black px-6 py-3 rounded-xl font-semibold text-sm hover:bg-gold-400 transition-colors"
          >
            Try again
          </button>
          <Link
            href="/"
            className="border border-white/10 px-6 py-3 rounded-xl font-semibold text-sm text-zinc-300 hover:bg-white/[0.04] transition-colors"
          >
            Go home
          </Link>
        </div>
      </div>
    </main>
  );
}
