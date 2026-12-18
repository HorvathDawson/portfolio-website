import React from 'react';
import spinColored from '/assets/projects/opensim2real/leg-colored-spritesheet.webp';
import spinOutline from '/assets/projects/opensim2real/leg-outline-spritesheet.webp';
import walkColored from '/assets/projects/opensim2real/leg-walk-colored-spritesheet.webp';
import walkOutline from '/assets/projects/opensim2real/leg-walk-outline-spritesheet.webp';
import './SpinningLeg.css';

type SpriteLegProps = {
  /** Line-art strip, shown at rest. */
  outline: string;
  /** Shaded strip, cross-faded in on hover. */
  colored: string;
  /** Frames in each strip (one row, each frame 637 x 824). */
  frames: number;
  /** One full loop, in seconds. */
  duration: number;
};

/** The OpenSim2Real leg drawn from two sprite strips (outline at rest, colour on hover). */
const SpriteLeg: React.FC<SpriteLegProps> = ({ outline, colored, frames, duration }) => {
  const vars = { '--leg-frames': frames, '--leg-duration': `${duration}s` } as React.CSSProperties;
  return (
    // Fills the card media height and centres the leg at its own aspect ratio.
    <div style={{ width: 'auto', height: '100%', maxHeight: '100%', aspectRatio: '637/824', margin: '0 auto', position: 'relative' }}>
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
        {/* Largest 637:824 box that fits the wrapper */}
        <div style={{ position: 'relative', aspectRatio: '637 / 824', width: '100%', height: 'auto', maxHeight: '100%', maxWidth: '100%', ...vars }}>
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
export const SpinningLeg: React.FC = () => <SpriteLeg outline={spinOutline} colored={spinColored} frames={24} duration={2} />;

/** The leg walking in place over scrolling ground (rendered by scripts/render-leg-walk.mjs). */
export const WalkingLeg: React.FC = () => <SpriteLeg outline={walkOutline} colored={walkColored} frames={24} duration={1.6} />;
