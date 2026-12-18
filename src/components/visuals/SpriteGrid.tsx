import React, { useEffect, useRef, useState } from 'react';
import './SpinningLeg.css';

/** A rendered loop laid out as a grid of frames (see scripts/render-leg-walk.mjs and the A40 render). */
export interface SpriteGridMeta {
  frames: number;
  cols: number;
  rows: number;
  fps: number;
  frameWidth: number;
  frameHeight: number;
}

interface SpriteGridProps {
  /** Line-art sheet, shown at rest. */
  outline: string;
  /** Colour sheet, cross-faded in on hover. */
  colored: string;
  meta: SpriteGridMeta;
  /** The frame held with reduced motion. */
  stillFrame: number;
  /** Accessible name; the art is decorative when omitted. */
  label?: string;
}

/**
 * Plays a frame grid from script, outline and colour layers in step. The
 * sheets load once the card is near the viewport, and playback pauses while
 * it is off screen.
 */
export const SpriteGrid: React.FC<SpriteGridProps> = ({ outline, colored, meta, stillFrame, label }) => {
  const { frames, cols, rows, fps, frameWidth, frameHeight } = meta;
  const boxRef = useRef<HTMLDivElement>(null);
  const layerRefs = useRef<(HTMLDivElement | null)[]>([]);
  const [near, setNear] = useState(false);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([entry]) => {
        setVisible(entry.isIntersecting);
        if (entry.isIntersecting) setNear(true);
      },
      { rootMargin: '300px 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    const show = (i: number) => {
      const x = cols > 1 ? ((i % cols) / (cols - 1)) * 100 : 0;
      const y = rows > 1 ? (Math.floor(i / cols) / (rows - 1)) * 100 : 0;
      for (const layer of layerRefs.current) if (layer) layer.style.backgroundPosition = `${x}% ${y}%`;
    };
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      show(stillFrame);
      return;
    }
    if (!visible) return;
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      show(Math.floor(((now - start) / 1000) * fps) % frames);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [visible, frames, cols, rows, fps, stillFrame]);

  const aspect = `${frameWidth} / ${frameHeight}`;
  const layer = (src: string): React.CSSProperties => ({
    backgroundImage: near ? `url(${src})` : undefined,
    backgroundSize: `${cols * 100}% ${rows * 100}%`,
    backgroundRepeat: 'no-repeat',
    backgroundPosition: '0% 0%',
  });
  return (
    <div
      style={{ width: 'auto', height: '100%', maxHeight: '100%', aspectRatio: aspect, margin: '0 auto', position: 'relative' }}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    >
      <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
        <div ref={boxRef} style={{ position: 'relative', aspectRatio: aspect, width: '100%', height: 'auto', maxHeight: '100%', maxWidth: '100%' }}>
          <div
            ref={(el) => { layerRefs.current[0] = el; }}
            className="leg-grid-layer background-layer"
            style={{ ...layer(outline), opacity: 1, zIndex: 1 }}
          />
          <div
            ref={(el) => { layerRefs.current[1] = el; }}
            className="leg-grid-layer foreground-layer"
            style={{ ...layer(colored), opacity: 0, zIndex: 2, pointerEvents: 'none' }}
          />
        </div>
      </div>
    </div>
  );
};
