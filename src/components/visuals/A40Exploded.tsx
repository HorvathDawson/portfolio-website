import React from 'react';
import colored from '/assets/projects/a40-render/a40-exploded-colored-v6.webp';
import outline from '/assets/projects/a40-render/a40-exploded-outline-v6.webp';
import meta from './a40-exploded.meta.json';
import { SpriteGrid } from './SpriteGrid';

/**
 * The Garage card: the Austin A40 from Dawson's CAD, rendered offline as a
 * three-quarter loop that comes apart and goes back together. Frame 0 is the
 * assembled car, held with reduced motion.
 */
export const A40Exploded: React.FC = () => (
  <SpriteGrid
    outline={outline}
    colored={colored}
    meta={meta}
    stillStep={meta.sequence.indexOf(meta.restFrame)}
    label="Austin A40 Devon coming apart into its main parts and going back together"
  />
);
