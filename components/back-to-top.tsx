'use client';

import { useEffect, useState } from 'react';

const SHOW_AFTER = 600;

export function BackToTop() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    let frame = 0;
    let shown = false;

    function update() {
      frame = 0;
      const next = window.scrollY > SHOW_AFTER;
      if (next === shown) return;
      shown = next;
      setVisible(next);
    }

    function handleScroll() {
      if (frame) return;
      frame = window.requestAnimationFrame(update);
    }

    handleScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', handleScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  function scrollToTop() {
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
  }

  return (
    <button
      type="button"
      onClick={scrollToTop}
      aria-label="回到顶部"
      title="回到顶部"
      tabIndex={visible ? 0 : -1}
      aria-hidden={!visible}
      className={`fixed right-4 bottom-[max(1.5rem,calc(env(safe-area-inset-bottom)+1rem))] z-50 inline-flex size-11 items-center justify-center rounded-full border border-fd-border bg-fd-background/80 text-fd-muted-foreground shadow-lg backdrop-blur transition-[opacity,transform,visibility] duration-200 hover:border-fd-primary/50 hover:text-fd-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fd-primary/40 active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100 sm:right-6 sm:size-10 ${
        visible
          ? 'visible translate-y-0 opacity-100'
          : 'invisible translate-y-2 opacity-0 pointer-events-none'
      }`}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="size-4"
        aria-hidden="true"
      >
        <path d="M12 19V5M5 12l7-7 7 7" />
      </svg>
    </button>
  );
}
