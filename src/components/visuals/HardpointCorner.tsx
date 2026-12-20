import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useContainFit } from '../../utils/useContainFit';
import { watchReducedMotion } from '../../utils/reducedMotion';
import { cornerFrame, readouts, VIEW_H, VIEW_W, type Shape } from './hardpointCorner';

/** Frame shown to visitors who prefer reduced motion: wheel in bump, steered a little. */
const STILL_T = 0.6;

const pathOf = (s: Shape) => {
  let d = '';
  for (let i = 0; i < s.pts.length; i += 2) d += `${i ? 'L' : 'M'}${s.pts[i].toFixed(1)} ${s.pts[i + 1].toFixed(1)}`;
  return s.closed ? `${d}Z` : d;
};

// Line drawing at rest; on hover the plates, tire and rotor fill with the card art's purple.
const HOVER_FILL = '#361c7d';
// Construction lines and dimensions are drawn thin, in their own colours, like a drawing's layers.
const CONSTRUCTION = '#3fd6c0';
const DIM = '#93a4c8';
const FONT = { fontFamily: 'Space Mono, monospace', fontSize: 8.5, letterSpacing: 0.3 };

const Layer: React.FC<{ shapes: Shape[]; hover: boolean; lines: string[] }> = ({ shapes, hover, lines }) => (
  <svg
    className={hover ? 'foreground-layer' : 'background-layer'}
    viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
    aria-hidden="true"
    style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: hover ? 0 : 1, overflow: 'visible' }}
  >
    {hover && (
      <defs>
        <linearGradient id="hp-corner-stroke" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ff5a7a" />
          <stop offset="1" stopColor="#4f7bff" />
        </linearGradient>
      </defs>
    )}
    {shapes.map((s, i) => {
      if (s.text) {
        return (
          <text key={i} x={s.pts[0]} y={s.pts[1]} textAnchor={s.anchor} fill={DIM} {...FONT}>
            {s.text}
          </text>
        );
      }
      const color = s.kind === 'part' ? (hover ? 'url(#hp-corner-stroke)' : '#fff') : s.kind === 'construction' ? CONSTRUCTION : DIM;
      return (
        <path
          key={i}
          d={pathOf(s)}
          fill={hover && s.solid ? HOVER_FILL : 'none'}
          stroke={color}
          strokeWidth={s.width}
          strokeDasharray={s.dashed ? '5 3' : undefined}
          strokeLinejoin="round"
          strokeLinecap={s.kind === 'part' ? 'round' : 'butt'}
          opacity={s.kind === 'part' ? 1 : 0.9}
        />
      );
    })}
    {lines.map((l, i) => (
      <text key={`r${i}`} x={VIEW_W - 6} y={14 + i * 12} textAnchor="end" fill={DIM} {...FONT}>
        {l}
      </text>
    ))}
  </svg>
);

/**
 * A front corner (geometry from Hardpoint's own solver) moving through bump and steer:
 * the arms swing, the coil-over compresses and the tie rod turns the wheel.
 * Drawn live as SVG; it only animates while on screen.
 */
export const HardpointCorner: React.FC = () => {
  const containerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [t, setT] = useState(STILL_T);
  const [reduced, setReduced] = useState(false);
  useContainFit(containerRef, contentRef, VIEW_W / VIEW_H);
  useEffect(() => watchReducedMotion(setReduced), []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || reduced) return;
    let raf = 0;
    let start = 0;
    let last = 0;
    const tick = (now: number) => {
      if (!start) start = now - STILL_T * 1000;
      // ~30 fps is plenty for line art and halves the work
      if (now - last > 32) {
        last = now;
        setT((now - start) / 1000);
      }
      raf = requestAnimationFrame(tick);
    };
    const io = new IntersectionObserver(([e]) => {
      cancelAnimationFrame(raf);
      if (e.isIntersecting) {
        start = 0;
        raf = requestAnimationFrame(tick);
      }
    }, { rootMargin: '100px' });
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [reduced]);

  const shown = reduced ? STILL_T : t;
  const shapes = useMemo(() => cornerFrame(shown), [shown]);
  const lines = useMemo(() => {
    const r = readouts(shown);
    const sign = (v: number) => (v < 0 ? '\u2212' : '+');
    return [`BUMP ${sign(r.bump)}${Math.abs(r.bump).toFixed(0).padStart(2, '0')} mm`, `CAMBER ${sign(r.camber)}${Math.abs(r.camber).toFixed(2)}\u00b0`];
  }, [shown]);
  return (
    <div
      ref={containerRef}
      style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
    >
      <div ref={contentRef} style={{ position: 'relative' }} role="img" aria-label="A car's front suspension corner moving through bump and steer">
        <Layer shapes={shapes} hover={false} lines={lines} />
        <Layer shapes={shapes} hover lines={lines} />
      </div>
    </div>
  );
};
