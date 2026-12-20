'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import { fireGoldConfetti } from '@/lib/confetti';
import { storage } from '@/lib/storage';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const DISMISS_KEY = 'gp_install_dismissed_at';
const DISMISS_DAYS = 7;

function isStandalone() {
  if (typeof window === 'undefined') return false;
  const media = window.matchMedia?.('(display-mode: standalone)')?.matches;
  return !!media || (navigator as any).standalone === true;
}

function isIos() {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  if (/iphone|ipad|ipod/i.test(ua)) return true;
  // iPadOS 13+ reports itself as a Mac; touch points give it away.
  return /macintosh/i.test(ua) && navigator.maxTouchPoints > 1;
}

function isIosSafari() {
  if (!isIos()) return false;
  const ua = navigator.userAgent;
  // Only Safari can install on iOS - Chrome/Firefox/Edge and in-app browsers cannot.
  return /safari/i.test(ua) && !/crios|fxios|edgios|opios|instagram|fbav|fban|line\/|snapchat|tiktok|wv\)/i.test(ua);
}

function wasDismissedRecently() {
  try {
    const at = Number(storage.get(DISMISS_KEY) || 0);
    return at > 0 && Date.now() - at < DISMISS_DAYS * 24 * 60 * 60 * 1000;
  } catch {
    return false;
  }
}

function PhoneIcon({ className = '' }: { className?: string }) {
  return (
    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <rect x="6" y="2" width="12" height="20" rx="3" />
      <line x1="10" y1="18.5" x2="14" y2="18.5" />
    </svg>
  );
}

function ShareIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="inline-block align-[-2px] text-gold-400">
      <path d="M12 3v12" />
      <path d="M8 7l4-4 4 4" />
      <path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" />
    </svg>
  );
}

export default function PWAInstall() {
  const pathname = usePathname();
  const promptRef = useRef<BeforeInstallPromptEvent | null>(null);
  const [canPrompt, setCanPrompt] = useState(false);
  const [mode, setMode] = useState<'native' | 'ios' | null>(null);
  const [visible, setVisible] = useState(false);
  const [installing, setInstalling] = useState(false);

  const hiddenRoute = pathname?.startsWith('/admin');

  useEffect(() => {
    if (hiddenRoute || isStandalone() || wasDismissedRecently()) return;

    let showTimer: ReturnType<typeof setTimeout> | undefined;

    const onBeforeInstall = (e: Event) => {
      e.preventDefault(); // keep the mini-infobar from appearing; we show our own UI
      promptRef.current = e as BeforeInstallPromptEvent;
      setCanPrompt(true);
      setMode('native');
      showTimer = setTimeout(() => setVisible(true), 2500);
    };

    const onInstalled = () => {
      setVisible(false);
      fireGoldConfetti();
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);

    // The event may have fired before React hydrated: an early listener in
    // layout.tsx stashes it on window.
    const earlyPrompt = (window as any).__gpInstallPrompt as BeforeInstallPromptEvent | undefined;
    if (earlyPrompt) onBeforeInstall(earlyPrompt);

    // iOS has no install prompt API: show instructions instead.
    if (isIos()) {
      setMode('ios');
      showTimer = setTimeout(() => setVisible(true), 3500);
    }

    return () => {
      if (showTimer) clearTimeout(showTimer);
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, [hiddenRoute]);

  const dismiss = () => {
    setVisible(false);
    try { storage.set(DISMISS_KEY, String(Date.now())); } catch { /* ignore */ }
  };

  const install = async () => {
    const prompt = promptRef.current;
    if (!prompt) return;
    setInstalling(true);
    try {
      await prompt.prompt();
      const { outcome } = await prompt.userChoice;
      if (outcome === 'accepted') {
        fireGoldConfetti();
        setVisible(false);
      } else {
        dismiss();
      }
      promptRef.current = null;
      setCanPrompt(false);
    } finally {
      setInstalling(false);
    }
  };

  if (!mode || hiddenRoute) return null;

  return (
    <AnimatePresence>
      {visible && (
        <motion.aside
          key="pwa-install"
          role="dialog"
          aria-label="Install the GoldenPrime app"
          initial={{ opacity: 0, y: 90, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 90, scale: 0.96 }}
          transition={{ type: 'spring', stiffness: 260, damping: 24 }}
          className="fixed z-[9990] bottom-20 left-4 right-4 md:right-auto md:left-5 md:bottom-5 md:w-[360px]
            bg-zinc-950/95 backdrop-blur-xl border border-gold-500/25 rounded-2xl overflow-hidden
            shadow-2xl shadow-black/60"
        >
          {/* animated gold glow behind the content */}
          <motion.div
            aria-hidden
            className="absolute -top-16 -right-10 w-40 h-40 rounded-full pointer-events-none"
            style={{ background: 'radial-gradient(circle, rgba(212,175,55,0.18) 0%, transparent 70%)' }}
            animate={{ opacity: [0.5, 1, 0.5], scale: [1, 1.15, 1] }}
            transition={{ duration: 4, repeat: Infinity, ease: 'easeInOut' }}
          />

          <button
            onClick={dismiss}
            aria-label="Dismiss"
            className="absolute top-3 right-3 z-10 w-7 h-7 rounded-full flex items-center justify-center text-zinc-500 hover:text-white hover:bg-white/10 transition-colors"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
          </button>

          <div className="relative p-4 pr-9">
            <div className="flex items-start gap-3">
              <div className="relative shrink-0">
                <motion.div
                  className="w-11 h-11 rounded-xl bg-gold-500/15 border border-gold-500/30 flex items-center justify-center text-gold-400"
                  animate={{ y: [0, -3, 0] }}
                  transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut' }}
                >
                  <PhoneIcon />
                </motion.div>
                <motion.span
                  aria-hidden
                  className="absolute inset-0 rounded-xl border border-gold-500/40 pointer-events-none"
                  animate={{ scale: [1, 1.35], opacity: [0.6, 0] }}
                  transition={{ duration: 2, repeat: Infinity, ease: 'easeOut' }}
                />
              </div>
              <div className="min-w-0">
                <p className="font-semibold text-sm text-white leading-snug">Get the GoldenPrime app</p>
                <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
                  One tap from your home screen - full screen, faster access, no app store needed.
                </p>
              </div>
            </div>

            {mode === 'ios' ? (
              isIosSafari() ? (
                <ol className="mt-3 space-y-1.5 text-xs text-zinc-300">
                  <li className="flex items-center gap-2"><span className="w-4 h-4 rounded-full bg-gold-500/15 text-gold-400 text-[10px] font-bold flex items-center justify-center shrink-0">1</span>Tap <ShareIcon /> Share in the toolbar</li>
                  <li className="flex items-center gap-2"><span className="w-4 h-4 rounded-full bg-gold-500/15 text-gold-400 text-[10px] font-bold flex items-center justify-center shrink-0">2</span>Choose <span className="text-white font-medium">Add to Home Screen</span></li>
                  <li className="flex items-center gap-2"><span className="w-4 h-4 rounded-full bg-gold-500/15 text-gold-400 text-[10px] font-bold flex items-center justify-center shrink-0">3</span>Tap <span className="text-white font-medium">Add</span> - done</li>
                </ol>
              ) : (
                <p className="mt-3 text-xs text-zinc-300 leading-relaxed">
                  On iPhone, only <span className="text-white font-medium">Safari</span> can install apps.
                  Open <span className="text-gold-400">this site in Safari</span>, tap the Share icon, then{' '}
                  <span className="text-white font-medium">Add to Home Screen</span>.
                </p>
              )
            ) : (
              <div className="mt-3 flex items-center gap-2">
                <motion.button
                  onClick={install}
                  disabled={!canPrompt || installing}
                  whileTap={{ scale: 0.97 }}
                  className="relative flex-1 overflow-hidden py-2.5 rounded-xl font-semibold text-sm text-black
                    disabled:opacity-60 disabled:cursor-not-allowed"
                  style={{ background: 'linear-gradient(135deg, #FFD700 0%, #D4AF37 50%, #B8960F 100%)' }}
                >
                  {/* shimmer sweep */}
                  <motion.span
                    aria-hidden
                    className="absolute inset-y-0 w-1/3 pointer-events-none"
                    style={{ background: 'linear-gradient(90deg, transparent, rgba(255,255,255,0.45), transparent)' }}
                    initial={{ x: '-150%' }}
                    animate={{ x: '400%' }}
                    transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut', repeatDelay: 1.4 }}
                  />
                  <span className="relative flex items-center justify-center gap-2">
                    {installing ? (
                      <svg className="animate-spin" width="15" height="15" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" opacity="0.3" /><path d="M12 2a10 10 0 0 1 10 10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" /></svg>
                    ) : (
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v12" /><path d="M7 11l5 5 5-5" /><path d="M5 21h14" /></svg>
                    )}
                    {installing ? 'Installing...' : 'Install app'}
                  </span>
                </motion.button>
                <button
                  onClick={dismiss}
                  className="px-3 py-2.5 rounded-xl text-sm font-medium text-zinc-400 border border-white/10 hover:bg-white/[0.04] hover:text-white transition-colors"
                >
                  Not now
                </button>
              </div>
            )}
          </div>

          {/* bottom progress accent */}
          <motion.div
            aria-hidden
            className="h-[2px] origin-left"
            style={{ background: 'linear-gradient(90deg, #FFD700, #D4AF37, transparent)' }}
            initial={{ scaleX: 0 }}
            animate={{ scaleX: 1 }}
            transition={{ duration: 1.2, ease: 'easeOut' }}
          />
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
