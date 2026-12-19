import React from 'react';
import colored from '/assets/projects/a40-render/a40-exploded-colored-v4.webp';
import coloredSmall from '/assets/projects/a40-render/a40-exploded-colored-v4-half.webp';
import outline from '/assets/projects/a40-render/a40-exploded-outline-v4.webp';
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
    coloredSmall={coloredSmall}
    meta={meta}
    stillFrame={meta.restFrame}
    label="Austin A40 Devon coming apart into its main parts and going back together"
  />
);
