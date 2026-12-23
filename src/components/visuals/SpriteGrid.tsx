import React, { useEffect, useRef, useState } from 'react';
import { STACKED_QUERY } from '../../utils/stacked';
import './SpinningLeg.css';

/** A rendered loop laid out as a grid of frames (see scripts/render-leg-walk.mjs and the A40 render). */
export interface SpriteGridMeta {
  frames: number;
  cols: number;
  rows: number;
  fps: number;
  frameWidth: number;
  frameHeight: number;
  /** Play order as sheet frame indices, when the loop reuses frames (default 0..frames-1). */
  sequence?: number[];
  /** Captions as [step in the play order, text], each shown until the next. */
  labels?: [number, string][];
}

interface SpriteGridProps {
  /** Line-art sheet, shown at rest. */
  outline: string;
  /** Colour sheet, cross-faded in on hover. */
  colored: string;
  meta: SpriteGridMeta;
  /** The step of the play order held with reduced motion. */
  stillStep: number;
  /** Accessible name; the art is decorative when omitted. */
  label?: string;
}

/**
 * Plays a frame grid from script, outline and colour layers in step, and
 * downloads only what is shown: side by side, the outline once the card is
 * near the viewport and the colour sheet on the card's first hover; stacked,
 * only the colour sheet (at full size: half-size sheets looked soft on phones).
 * Playback pauses while the card is off screen.
 */
export const SpriteGrid: React.FC<SpriteGridProps> = ({ outline, colored, meta, stillStep, label }) => {
  const { frames, cols, rows, fps, frameWidth, frameHeight, sequence, labels } = meta;
  const boxRef = useRef<HTMLDivElement>(null);
  const captionRef = useRef<HTMLSpanElement>(null);
  const layerRefs = useRef<(HTMLDivElement | null)[]>([]);
  const [near, setNear] = useState(false);
  const [visible, setVisible] = useState(false);
  // Stacked layouts show only the colour layer (App.css forces it on).
  const [stacked] = useState(() => window.matchMedia(STACKED_QUERY).matches);
  const [wantColour, setWantColour] = useState(stacked);
  const [colourReady, setColourReady] = useState(false);
  const steps = sequence?.length ?? frames;

  // Side by side: ask for the colour sheet when the card is first hovered
  // (ProjectCard marks it is-hovered).
  useEffect(() => {
    if (wantColour) return;
    const card = boxRef.current?.closest('.project-card');
    if (!card) return;
    const check = () => { if (card.classList.contains('is-hovered')) setWantColour(true); };
    const mo = new MutationObserver(check);
    mo.observe(card, { attributes: true, attributeFilter: ['class'] });
    card.addEventListener('pointerenter', check);
    return () => { mo.disconnect(); card.removeEventListener('pointerenter', check); };
  }, [wantColour]);

  // Fetch the colour sheet, and only paint it once it has loaded.
  useEffect(() => {
    if (!near || !wantColour || colourReady) return;
    const img = new Image();
    img.onload = () => setColourReady(true);
    img.src = colored;
  }, [near, wantColour, colourReady, colored]);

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
    const show = (step: number) => {
      const i = sequence ? sequence[step] : step;
      const x = cols > 1 ? ((i % cols) / (cols - 1)) * 100 : 0;
      const y = rows > 1 ? (Math.floor(i / cols) / (rows - 1)) * 100 : 0;
      for (const layer of layerRefs.current) if (layer) layer.style.backgroundPosition = `${x}% ${y}%`;
      const caption = labels?.reduce((text, [from, next]) => (from <= step ? next : text), '') ?? '';
      if (captionRef.current && captionRef.current.textContent !== caption) captionRef.current.textContent = caption;
    };
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      show(stillStep);
      return;
    }
    if (!visible) return;
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      show(Math.floor(((now - start) / 1000) * fps) % steps);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [visible, steps, sequence, labels, cols, rows, fps, stillStep]);

  const aspect = `${frameWidth} / ${frameHeight}`;
  const layer = (src: string, load: boolean): React.CSSProperties => ({
    backgroundImage: load ? `url(${src})` : undefined,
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
            style={{ ...layer(outline, near && !stacked), opacity: 1, zIndex: 1 }}
          />
          {/* Holds the outline up on a first hover until the colour sheet arrives. */}
          {!stacked && !colourReady && (
            <div
              ref={(el) => { layerRefs.current[2] = el; }}
              className="leg-grid-layer"
              style={{ ...layer(outline, near), zIndex: 3, pointerEvents: 'none' }}
            />
          )}
          <div
            ref={(el) => { layerRefs.current[1] = el; }}
            className="leg-grid-layer foreground-layer"
            style={{ ...layer(colored, colourReady), opacity: 0, zIndex: 2, pointerEvents: 'none' }}
          />
          {labels && <span ref={captionRef} className="leg-grid-caption" aria-hidden="true" />}
        </div>
      </div>
    </div>
  );
};
