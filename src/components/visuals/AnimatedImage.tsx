import React from 'react';
import { REDUCED_MOTION_QUERY } from '../../utils/reducedMotion';
import { STACKED_QUERY } from '../../utils/stacked';

/**
 * An animated WebP that swaps to its static `*-still.webp` (written by
 * scripts/make-stills.py) when the visitor prefers reduced motion.
 * With `half`, stacked layouts (phones, small tablets) get `*-half.webp`, a
 * half-size copy, since the art is drawn much smaller there.
 * `display: contents` keeps <picture> out of layout, so the <img> sizes and
 * positions exactly as it would on its own.
 */
export const AnimatedImage: React.FC<React.ImgHTMLAttributes<HTMLImageElement> & { src: string; half?: boolean }> = ({ src, half, alt = '', ...img }) => (
  <picture style={{ display: 'contents' }}>
    <source media={REDUCED_MOTION_QUERY} srcSet={src.replace(/\.webp$/, '-still.webp')} />
    {half && <source media={STACKED_QUERY} srcSet={src.replace(/\.webp$/, '-half.webp')} />}
    <img src={src} alt={alt} {...img} />
  </picture>
);
