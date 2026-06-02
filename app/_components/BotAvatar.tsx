'use client';

import { useEffect, useRef } from 'react';

/**
 * The front-desk assistant's "presence" — a ring of rainbow ticks that breathe
 * and ripple, rendered on a canvas. It's a single persistent avatar (not one per
 * message): it waits in the zero-state alongside the suggestion pills and sits
 * just below the conversation once it's going.
 *
 * Geometry is tuned in abstract baseline units and scaled so the tick tips reach
 * the canvas edge — the canvas is the bounding square of the tick ring, with only
 * a hair of headroom for the breathe/float peak. The canvas is drawn at
 * devicePixelRatio for crispness. Honors `prefers-reduced-motion` with a static frame.
 *
 * `thinking` quickens and intensifies the motion while a request is in flight.
 * Speed and amplitude are driven by an `intensity` value (0 = lazy idle pulse,
 * 1 = full thinking) that we ease toward its target each frame, and the phase is
 * advanced by accumulating speed-scaled time rather than reading the wall clock —
 * so toggling thinking on/off ramps smoothly with no phase jump.
 */

const COLORS = [
  '#FF4E4E', '#FF6B35', '#FF9500', '#FFCC00',
  '#A8D400', '#3CB371', '#1DB8A0', '#2196F3',
  '#5B6EF5', '#8B5CF6', '#C84B9E', '#F0476A',
];

// Animation/shape constants in abstract baseline units (see `scale` in drawFrame).
const N = 16; // number of ticks
const R = 46; // ring radius (inner hole); R + LEN stays 52 so the outer edge still fills
const LEN = 20; // tick length (grown inward to tighten the negative space)
const W_TICK = 7//5.5; // tick width
const BREATHE_PERIOD = 3.8; // seconds
const WAVE_PERIOD = 4.2; // seconds for one ripple lap
const SWING_AMP = 11; // degrees of tick sway (at idle)
const OPACITY_MAX = 1.0;

// How idle (intensity 0) differs from thinking (intensity 1). The avatar lerps
// between these by the current eased intensity.
const SPEED_IDLE = 1.0;
const SPEED_THINKING = 2.3; // phase advances ~2.3× faster while thinking
const SWING_MULT_THINKING = 1.7; // ticks sway wider
const BREATHE_DEPTH_IDLE = 0.07;
const BREATHE_DEPTH_THINKING = 0.11;
const OPACITY_MIN_IDLE = 0.55; // shallow contrast at rest
const OPACITY_MIN_THINKING = 0.38; // deeper, snappier contrast while thinking
const INTENSITY_EASE = 4; // per-second rate the intensity chases its target

/** Linear interpolation. */
function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** 0→1 cosine-ish easing of a phase in turns. */
function ease(t: number): number {
  return (Math.sin(t * Math.PI * 2) + 1) / 2;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/**
 * Paint one frame at animation time `t` (already speed-scaled) into a `size`×`size`
 * space. `intensity` (0→1) widens the sway, deepens the breathe and sharpens the
 * opacity contrast — the visual half of "thinking"; the speed half lives in how
 * fast `t` is advanced by the caller.
 */
function drawFrame(
  ctx: CanvasRenderingContext2D,
  size: number,
  t: number,
  intensity: number,
): void {
  // Fit the ring to the canvas: a tick tip at rest reaches R + LEN, so scale that
  // to half the canvas minus a sliver of headroom for the breathe/float peak.
  const HEADROOM = 2;
  const scale = (size / 2 - HEADROOM) / (R + LEN);
  const r = R * scale;
  const len = LEN * scale;
  const wTick = W_TICK * scale;
  const cx = size / 2;
  const cy = size / 2;

  ctx.clearRect(0, 0, size, size);

  const breatheDepth = lerp(BREATHE_DEPTH_IDLE, BREATHE_DEPTH_THINKING, intensity);
  const swingAmp = SWING_AMP * lerp(1, SWING_MULT_THINKING, intensity);
  const opacityMin = lerp(OPACITY_MIN_IDLE, OPACITY_MIN_THINKING, intensity);

  const breathe = 1 - breatheDepth + breatheDepth * ease(t / BREATHE_PERIOD);
  const floatY = Math.sin((t / BREATHE_PERIOD) * Math.PI * 2) * 2 * scale;

  ctx.save();
  ctx.translate(cx, cy + floatY);
  ctx.scale(breathe, breathe);

  for (let i = 0; i < N; i++) {
    const baseAngle = (i / N) * Math.PI * 2 - Math.PI / 2;
    const phase = (i / N) * Math.PI * 2;
    const waveVal = Math.sin((t / WAVE_PERIOD) * Math.PI * 2 - phase);
    const swing = waveVal * swingAmp * (Math.PI / 180);
    const opacity = opacityMin + (OPACITY_MAX - opacityMin) * ((waveVal + 1) / 2);
    const color = COLORS[Math.floor((i / N) * COLORS.length)];

    ctx.save();
    ctx.translate(Math.cos(baseAngle) * r, Math.sin(baseAngle) * r);
    ctx.rotate(baseAngle + Math.PI / 2 + swing);
    ctx.globalAlpha = opacity;
    ctx.fillStyle = color;
    roundRect(ctx, -wTick / 2, 0, wTick, len, wTick / 2);
    ctx.fill();
    ctx.restore();
  }

  ctx.restore();
}

export function BotAvatar({
  size = 44,
  thinking = false,
  className = '',
  label = 'Front desk assistant',
}: {
  size?: number;
  thinking?: boolean;
  className?: string;
  label?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // The animation loop reads the live target from a ref so toggling `thinking`
  // never tears down or restarts the canvas — it just changes where the eased
  // intensity is heading.
  const targetIntensityRef = useRef(thinking ? 1 : 0);
  targetIntensityRef.current = thinking ? 1 : 0;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Render at device resolution so the ticks stay crisp on retina screens.
    const dpr = window.devicePixelRatio || 1;
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx.scale(dpr, dpr);

    const reduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (reduced) {
      drawFrame(ctx, size, 0, 0); // a single calm frame, no animation loop
      return;
    }

    let raf = 0;
    let prevTs: number | null = null;
    let animTime = 0; // accumulated, speed-scaled phase
    let intensity = targetIntensityRef.current;
    const loop = (ts: number) => {
      const dt = prevTs === null ? 0 : (ts - prevTs) / 1000;
      prevTs = ts;

      // Ease intensity toward its target, then derive speed from it. Advancing
      // animTime by speed·dt (instead of using wall time) keeps the phase
      // continuous as speed changes.
      const target = targetIntensityRef.current;
      intensity += (target - intensity) * Math.min(1, INTENSITY_EASE * dt);
      animTime += dt * lerp(SPEED_IDLE, SPEED_THINKING, intensity);

      drawFrame(ctx, size, animTime, intensity);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [size]);

  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label={thinking ? `${label} (thinking)` : label}
      style={{ width: size, height: size }}
      className={className}
    />
  );
}
