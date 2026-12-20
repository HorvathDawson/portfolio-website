import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useContainFit } from '../../utils/useContainFit';
import { watchReducedMotion } from '../../utils/reducedMotion';
import { cornerFrame, VIEW_H, VIEW_W, type Shape } from './hardpointCorner';

/** Frame shown to visitors who prefer reduced motion: the wheel up on the bump. */
const STILL_T = 1.08;

const pathOf = (s: Shape) => {
  let d = '';
  for (let i = 0; i < s.pts.length; i += 2) d += `${i ? 'L' : 'M'}${s.pts[i].toFixed(1)} ${s.pts[i + 1].toFixed(1)}`;
  return s.closed ? `${d}Z` : d;
};

// Fills: cool greys at rest, the card art's purple on hover, lighter where the light hits.
const mix = (a: number[], b: number[], k: number) => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * k)).join(',')})`;
const restFill = (l: number) => mix([18, 20, 38], [78, 86, 120], l);
const hoverFill = (l: number) => mix([30, 14, 80], [120, 78, 230], l);

const Layer: React.FC<{ shapes: Shape[]; hover: boolean }> = ({ shapes, hover }) => (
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
      const fill = s.light === null ? 'none' : hover ? hoverFill(s.light) : restFill(s.light);
      // unoutlined faces (the bump's strips) get a hairline of their own fill so no seams show between them
      const seamless = s.width === 0;
      return (
        <path
          key={i}
          d={pathOf(s)}
          fill={fill}
          stroke={seamless ? fill : hover ? 'url(#hp-corner-stroke)' : '#fff'}
          strokeWidth={seamless ? 0.8 : s.width}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      );
    })}
  </svg>
);

/**
 * A front corner (geometry from Hardpoint's own solver) driving over a speed bump:
 * the wheel rides up, the arms swing and the coil-over compresses, then it settles.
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
  return (
    <div
      ref={containerRef}
      style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
    >
      <div ref={contentRef} style={{ position: 'relative' }} role="img" aria-label="A car's front suspension corner driving over a speed bump">
        <Layer shapes={shapes} hover={false} />
        <Layer shapes={shapes} hover />
      </div>
    </div>
  );
};
