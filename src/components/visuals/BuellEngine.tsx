import React, { useEffect, useRef, useState } from 'react';
import { centerOffset, onScrollMotion } from '../../utils/scrollFrame';
import meta from './buell-assemble.meta.json';
import './BuellEngine.css';

const ART = '/assets/projects/buell-lightning/engine';
/** Stacked layouts show only the colour layers (App.css forces them on below this width). */
const STACKED_QUERY = '(max-width: 991px)';
/** On stacked layouts the engine is together once the card is this far (of half the viewport) from the centre. */
const TOGETHER_AT = 0.2;

/**
 * The Buell XB12, rendered from Dawson's CAD by scripts/engine-run/ (one renderer for every layer).
 * At rest: the engine apart, as line art. On hover the colour sprite plays the parts coming
 * together (frame 0 apart, last frame assembled), then the running engine (a still of the
 * parts that never move, under an animation of the ones that do) fades in, like the PAPR card.
 * Stacked layouts have no hover: scrolling the card up the screen brings the parts together,
 * and once together it runs. Colour art downloads only when it is about to be shown.
 */
export const BuellEngine: React.FC = () => {
  const frameRef = useRef<HTMLDivElement>(null);
  const spriteRef = useRef<HTMLDivElement>(null);
  const runRef = useRef<HTMLDivElement>(null);
  const [stacked] = useState(() => window.matchMedia(STACKED_QUERY).matches);
  const [near, setNear] = useState(false);
  const [wantColour, setWantColour] = useState(stacked);
  const half = stacked ? '-half' : '';

  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const io = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) setNear(true); }, { rootMargin: '300px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // Side by side: fetch the colour art on the card's first hover (ProjectCard marks it is-hovered).
  useEffect(() => {
    if (wantColour) return;
    const card = frameRef.current?.closest('.project-card');
    if (!card) return;
    const check = () => { if (card.classList.contains('is-hovered')) setWantColour(true); };
    const mo = new MutationObserver(check);
    mo.observe(card, { attributes: true, attributeFilter: ['class'] });
    card.addEventListener('pointerenter', check);
    return () => { mo.disconnect(); card.removeEventListener('pointerenter', check); };
  }, [wantColour]);

  // Stacked: scroll position picks the sprite frame; together, it runs. Reduced motion holds it together.
  useEffect(() => {
    const frame = frameRef.current;
    if (!stacked || !frame) return;
    const show = (t: number) => {
      const i = Math.round(t * (meta.frames - 1));
      const x = ((i % meta.cols) / (meta.cols - 1)) * 100;
      const y = (Math.floor(i / meta.cols) / (meta.rows - 1)) * 100;
      if (spriteRef.current) spriteRef.current.style.backgroundPosition = `${x}% ${y}%`;
      runRef.current?.classList.toggle('is-running', t >= 1);
    };
    return onScrollMotion(
      frame,
      () => show(Math.min(1, Math.max(0, (1 - centerOffset(frame)) / (1 - TOGETHER_AT)))),
      () => show(1),
    );
  }, [stacked]);

  const colour = near && wantColour;
  return (
    <div className="buell-engine" role="img" aria-label="Buell XB12 engine in section, coming together and then running: crank turning, pistons, valves and the four strokes">
      <div ref={frameRef} className="buell-engine-frame">
        {/* Always in the DOM: ProjectCard finds the layers once, on mount. */}
        <img className="background-layer buell-layer" src={!stacked && near ? `${ART}/outline-exploded.webp` : undefined} alt="" style={{ position: 'absolute', zIndex: 1 }} />
        <div className="foreground-layer buell-layer" style={{ position: 'absolute', opacity: 0, zIndex: 2, pointerEvents: 'none' }}>
          <div
            ref={spriteRef}
            className="buell-assemble"
            style={{
              backgroundImage: colour ? `url(${ART}/assemble-sprite${half}.webp)` : undefined,
              backgroundSize: `${meta.cols * 100}% ${meta.rows * 100}%`,
            }}
          />
          <div ref={runRef} className="buell-running">
            {colour && (
              <>
                <img className="buell-layer" src={`${ART}/section-static${half}.webp`} alt="" />
                <picture>
                  <source media="(prefers-reduced-motion: reduce)" srcSet={`${ART}/section-view-still.webp`} />
                  <img className="buell-layer" src={`${ART}/section-view${half}.webp`} alt="" />
                </picture>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
