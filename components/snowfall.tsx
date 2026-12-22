'use client';

import { useEffect, useRef, useSyncExternalStore } from 'react';
import { isWinter } from '@/lib/season';

const MAX_DPR = 2;
const AREA_PER_FLAKE = 15000;
const MIN_FLAKES = 32;
const MAX_FLAKES = 140;
const SPRITE_COLORS = {
  dark: '255, 255, 255',
  light: '124, 155, 199',
} as const;

type Flake = {
  x: number;
  y: number;
  radius: number;
  speed: number;
  drift: number;
  swayAmp: number;
  swaySpeed: number;
  phase: number;
  alpha: number;
  twinkle: number;
  sprite: number;
};

type Sprites = [HTMLCanvasElement, HTMLCanvasElement, HTMLCanvasElement];

function randomRange(min: number, max: number) {
  return min + Math.random() * (max - min);
}

function createSprites(rgb: string): Sprites {
  const make = (coreAlpha: number) => {
    const sprite = document.createElement('canvas');
    sprite.width = 64;
    sprite.height = 64;
    const ctx = sprite.getContext('2d');
    if (!ctx) return sprite;
    const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    gradient.addColorStop(0, `rgba(${rgb}, ${coreAlpha})`);
    gradient.addColorStop(0.3, `rgba(${rgb}, ${coreAlpha * 0.9})`);
    gradient.addColorStop(0.65, `rgba(${rgb}, ${coreAlpha * 0.28})`);
    gradient.addColorStop(1, `rgba(${rgb}, 0)`);
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(32, 32, 32, 0, Math.PI * 2);
    ctx.fill();
    return sprite;
  };
  return [make(0.95), make(0.75), make(0.45)];
}

function createFlake(width: number, height: number, fromTop: boolean): Flake {
  const layer = Math.random();
  let radius: number;
  let speed: number;
  let alpha: number;
  let sprite: number;

  if (layer < 0.55) {
    // 远处的小雪花：细密、慢速、略带透明。
    radius = randomRange(0.7, 1.4);
    speed = randomRange(14, 30);
    alpha = randomRange(0.4, 0.65);
    sprite = 0;
  } else if (layer < 0.88) {
    radius = randomRange(1.4, 2.5);
    speed = randomRange(28, 50);
    alpha = randomRange(0.45, 0.7);
    sprite = 1;
  } else {
    // 近处的大雪花：柔和虚化、快速下落。
    radius = randomRange(2.6, 4.6);
    speed = randomRange(48, 82);
    alpha = randomRange(0.22, 0.4);
    sprite = 2;
  }

  return {
    x: randomRange(-radius, width + radius),
    y: fromTop ? -radius - Math.random() * 24 : randomRange(-radius, height + radius),
    radius,
    speed,
    drift: randomRange(-6, 6),
    swayAmp: randomRange(6, 22),
    swaySpeed: randomRange(0.4, 1.2),
    phase: randomRange(0, Math.PI * 2),
    alpha,
    twinkle: Math.random() < 0.4 ? 0 : randomRange(0.8, 2.2),
    sprite,
  };
}

function isDarkTheme() {
  const root = document.documentElement;
  if (root.classList.contains('dark')) return true;
  if (root.dataset.theme === 'dark') return true;
  return getComputedStyle(root).colorScheme.includes('dark');
}

function subscribeActive() {
  return () => {};
}

function getActiveSnapshot() {
  return isWinter();
}

function getActiveServerSnapshot() {
  return false;
}

export function Snowfall() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // 仅在冬季启用；服务端快照固定为 false，避免服务端与客户端时间不同导致水合不一致。
  const active = useSyncExternalStore(subscribeActive, getActiveSnapshot, getActiveServerSnapshot);

  useEffect(() => {
    if (!active) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reduceMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let flakes: Flake[] = [];
    let sprites = createSprites(isDarkTheme() ? SPRITE_COLORS.dark : SPRITE_COLORS.light);
    let dark = isDarkTheme();
    let width = 0;
    let height = 0;
    let frame = 0;
    let running = false;
    let lastTime = 0;
    let elapsed = 0;

    function resetSize() {
      width = window.innerWidth;
      height = window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
      canvas!.width = Math.max(1, Math.round(width * dpr));
      canvas!.height = Math.max(1, Math.round(height * dpr));
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
      const count = Math.min(
        MAX_FLAKES,
        Math.max(MIN_FLAKES, Math.round((width * height) / AREA_PER_FLAKE)),
      );
      flakes = Array.from({ length: count }, () => createFlake(width, height, false));
    }

    function draw(delta: number) {
      elapsed += delta;
      ctx!.clearRect(0, 0, width, height);
      const wind = Math.sin(elapsed * 0.00022) * 14;

      for (const flake of flakes) {
        flake.y += flake.speed * delta;
        flake.x +=
          (flake.drift + wind + Math.sin(elapsed * flake.swaySpeed + flake.phase) * flake.swayAmp) *
          delta;

        if (flake.y - flake.radius > height + 8) {
          Object.assign(flake, createFlake(width, height, true));
        }
        if (flake.x < -flake.radius - 8) flake.x = width + flake.radius;
        else if (flake.x > width + flake.radius + 8) flake.x = -flake.radius;

        const twinkle = flake.twinkle
          ? 0.8 + 0.2 * Math.sin(elapsed * flake.twinkle + flake.phase)
          : 1;
        ctx!.globalAlpha = flake.alpha * twinkle;
        const size = flake.radius * 7;
        ctx!.drawImage(sprites[flake.sprite], flake.x - size / 2, flake.y - size / 2, size, size);
      }
      ctx!.globalAlpha = 1;
    }

    function tick(time: number) {
      frame = 0;
      if (!running) return;
      const delta = lastTime ? Math.min((time - lastTime) / 1000, 0.05) : 0;
      lastTime = time;
      draw(delta);
      frame = window.requestAnimationFrame(tick);
    }

    function start() {
      if (running || document.hidden || reduceMotionQuery.matches) return;
      running = true;
      lastTime = 0;
      frame = window.requestAnimationFrame(tick);
    }

    function stop() {
      running = false;
      if (frame) {
        window.cancelAnimationFrame(frame);
        frame = 0;
      }
    }

    function handleThemeChange() {
      const nextDark = isDarkTheme();
      if (nextDark === dark) return;
      dark = nextDark;
      sprites = createSprites(dark ? SPRITE_COLORS.dark : SPRITE_COLORS.light);
    }

    function handleReducedMotionChange() {
      if (reduceMotionQuery.matches) {
        stop();
        ctx!.clearRect(0, 0, width, height);
      } else {
        start();
      }
    }

    function handleVisibilityChange() {
      if (document.hidden) stop();
      else start();
    }

    let resizeTimer = 0;
    function handleResize() {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        resetSize();
      }, 150);
    }

    const themeObserver = new MutationObserver(handleThemeChange);
    const schemeQuery = window.matchMedia('(prefers-color-scheme: dark)');

    resetSize();
    handleThemeChange();
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'style', 'data-theme'],
    });
    schemeQuery.addEventListener('change', handleThemeChange);
    reduceMotionQuery.addEventListener('change', handleReducedMotionChange);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('resize', handleResize, { passive: true });
    start();

    return () => {
      stop();
      window.clearTimeout(resizeTimer);
      themeObserver.disconnect();
      schemeQuery.removeEventListener('change', handleThemeChange);
      reduceMotionQuery.removeEventListener('change', handleReducedMotionChange);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('resize', handleResize);
    };
  }, [active]);

  if (!active) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="snowfall-canvas pointer-events-none fixed inset-0 z-30 h-full w-full select-none"
    />
  );
}
