import React from 'react';
import spinColored from '/assets/projects/opensim2real/leg-colored-spritesheet.webp';
import spinOutline from '/assets/projects/opensim2real/leg-outline-spritesheet.webp';
import hopColored from '/assets/projects/opensim2real/leg-hop-colored.webp';
import hopOutline from '/assets/projects/opensim2real/leg-hop-outline.webp';
import hopMetaJson from './leg-hop.meta.json';
import { SpriteGrid, type SpriteGridMeta } from './SpriteGrid';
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

const hopMeta = hopMetaJson as SpriteGridMeta & { sequence: number[]; labels: [number, string][] };
// Two hops into the last, successful episode.
const midHop = hopMeta.labels[hopMeta.labels.length - 1][0] + 32;

/**
 * The OpenSim2Real monopod on its planarizer "learning to hop": a long montage
 * (rendered by scripts/render-leg-walk.mjs from the CAD) laid out as a grid of
 * frames. Reduced motion holds a mid-air frame of the last episode.
 */
export const HoppingLeg: React.FC = () => <SpriteGrid outline={hopOutline} colored={hopColored} meta={hopMeta} stillStep={midHop} />;
