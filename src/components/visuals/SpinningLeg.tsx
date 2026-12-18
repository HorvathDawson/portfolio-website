import React, { useEffect, useRef, useState } from 'react';
import spinColored from '/assets/projects/opensim2real/leg-colored-spritesheet.webp';
import spinOutline from '/assets/projects/opensim2real/leg-outline-spritesheet.webp';
import walkColored from '/assets/projects/opensim2real/leg-walk-colored-spritesheet.webp';
import walkOutline from '/assets/projects/opensim2real/leg-walk-outline-spritesheet.webp';
import walkMeta from './leg-walk.meta.json';
import './SpinningLeg.css';

type SpriteLegProps = {
  /** Line-art strip, shown at rest. */
  outline: string;
  /** Shaded strip, cross-faded in on hover. */
  colored: string;
  /** Frames in each strip (one row). */
  frames: number;
  /** One frame's size in pixels (sets the aspect ratio). */
  frameWidth: number;
  frameHeight: number;
  /** One full loop, in seconds. */
  duration: number;
};

/** The OpenSim2Real leg drawn from two sprite strips (outline at rest, colour on hover). */
const SpriteLeg: React.FC<SpriteLegProps> = ({ outline, colored, frames, frameWidth, frameHeight, duration }) => {
  const aspect = `${frameWidth} / ${frameHeight}`;
  const vars = { '--leg-frames': frames, '--leg-duration': `${duration}s` } as React.CSSProperties;
  return (
    // Fills the card media height and centres the leg at its own aspect ratio.
    <div style={{ width: 'auto', height: '100%', maxHeight: '100%', aspectRatio: aspect, margin: '0 auto', position: 'relative' }}>
      <div
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden'
        }}
      >
        {/* Largest box of the frame's aspect that fits the wrapper */}
        <div style={{ position: 'relative', aspectRatio: aspect, width: '100%', height: 'auto', maxHeight: '100%', maxWidth: '100%', ...vars }}>
          <div
            className="spinning-leg-layer background-layer"
            style={{ backgroundImage: `url(${outline})`, opacity: 1, zIndex: 1 }}
          />
          <div
            className="spinning-leg-layer foreground-layer"
            style={{ backgroundImage: `url(${colored})`, opacity: 0, zIndex: 2, pointerEvents: 'none' }}
          />
        </div>
      </div>
    </div>
  );
};

/** The leg turning on the spot (pre-rendered 24-frame spin). */
export const SpinningLeg: React.FC = () => <SpriteLeg outline={spinOutline} colored={spinColored} frames={24} frameWidth={637} frameHeight={824} duration={2} />;

/**
 * The OpenSim2Real monopod on its planarizer "learning to walk": a long
 * montage (rendered by scripts/render-leg-walk.mjs from the CAD) laid out as a
 * grid of frames, stepped from script. The sheets load once the card is near
 * the viewport, and playback pauses while it is off screen.
 */
export const WalkingLeg: React.FC = () => {
  const { frames, cols, rows, fps, frameWidth, frameHeight } = walkMeta;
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
    // Reduced motion: hold one frame of the last, successful episode.
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      show(Math.floor(frames * 0.9));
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
  }, [visible, frames, cols, rows, fps]);

  const aspect = `${frameWidth} / ${frameHeight}`;
  const layer = (src: string): React.CSSProperties => ({
    backgroundImage: near ? `url(${src})` : undefined,
    backgroundSize: `${cols * 100}% ${rows * 100}%`,
    backgroundRepeat: 'no-repeat',
    backgroundPosition: '0% 0%',
  });
  return (
    <div style={{ width: 'auto', height: '100%', maxHeight: '100%', aspectRatio: aspect, margin: '0 auto', position: 'relative' }}>
      <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
        <div ref={boxRef} style={{ position: 'relative', aspectRatio: aspect, width: '100%', height: 'auto', maxHeight: '100%', maxWidth: '100%' }}>
          <div
            ref={(el) => { layerRefs.current[0] = el; }}
            className="leg-grid-layer background-layer"
            style={{ ...layer(walkOutline), opacity: 1, zIndex: 1 }}
          />
          <div
            ref={(el) => { layerRefs.current[1] = el; }}
            className="leg-grid-layer foreground-layer"
            style={{ ...layer(walkColored), opacity: 0, zIndex: 2, pointerEvents: 'none' }}
          />
        </div>
      </div>
    </div>
  );
};
