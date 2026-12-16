import React from 'react';
import { ArtLayer } from './ArtLayer';
import './PaprExplode.css';

const ART = '/assets/projects/papr';

/**
 * The PAPR in CAD (rendered by cad/render in github.com/HorvathDawson/papr).
 * At rest: the exploded view as line art. On hover the colour layer plays the
 * parts coming together (a 6 × 4 sprite grid, last frame = assembled), then
 * the airflow overlay fades in: in through the filters, along the hose and
 * out of the mask. Stacked layouts show the assembled colour view with airflow.
 * The motion runs even with reduced motion set: it's the point of the card.
 */
export const PaprExplode: React.FC = () => (
  <div className="papr-explode">
    <div className="papr-explode-frame">
      <ArtLayer layer="background" src={`${ART}/outline-exploded.webp`} alt="PAPR, exploded view" style={{ zIndex: 1 }} />
      <div className="papr-explode-layer foreground-layer" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', zIndex: 2, pointerEvents: 'none' }}>
        <div className="papr-explode-sprite" style={{ backgroundImage: `url(${ART}/colored-sprite.webp)` }} />
      </div>
      <ArtLayer layer="splash" className="papr-airflow" src={`${ART}/airflow.svg`} alt="" style={{ zIndex: 3 }} />
    </div>
  </div>
);
