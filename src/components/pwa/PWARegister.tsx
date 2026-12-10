'use client';

import { useEffect } from 'react';

export default function PWARegister() {
  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
    // The guest stay app is a private link, not an installed app: no service worker (and no
    // pre-caching of other pages) on a guest's phone.
    if (/^\/(stay|s)(\/|$)/.test(window.location.pathname)) return;
    const register = () => {
      navigator.serviceWorker.register('/sw.js').catch((err) => {
        console.warn('PWA: ServiceWorker registration failed: ', err);
      });
    };
    // Register even if the page finished loading before this component mounted
    if (document.readyState === 'complete') register();
    else window.addEventListener('load', register, { once: true });
  }, []);

  return null;
}
