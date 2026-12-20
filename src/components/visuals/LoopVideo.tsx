import React, { useEffect, useRef, useState } from 'react';
import { watchReducedMotion } from '../../utils/reducedMotion';
import { STACKED_QUERY } from '../../utils/stacked';

interface LoopVideoProps extends Omit<React.VideoHTMLAttributes<HTMLVideoElement>, 'src'> {
  /** An .mp4 (H.264). Its first frame or last frame lives beside it as `*-still.webp`. */
  src: string;
  /** Stacked layouts (phones, small tablets) get `*-half.mp4`, a half-size copy. */
  half?: boolean;
  alt?: string;
}

/**
 * A silent looping screen recording. Video is far smaller than the same frames
 * as an animated WebP. Nothing downloads until the video nears the viewport,
 * it pauses off screen, and visitors who prefer reduced motion get the still.
 */
export const LoopVideo: React.FC<LoopVideoProps> = ({ src, half, alt = '', className, style, ...video }) => {
  const ref = useRef<HTMLVideoElement>(null);
  const [reduced, setReduced] = useState(false);
  const still = src.replace(/\.mp4$/, '-still.webp');

  useEffect(() => watchReducedMotion(setReduced), []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // React doesn't set the muted attribute, and browsers only autoplay muted video.
    el.muted = true;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) el.play().catch(() => {});
        else el.pause();
      },
      { rootMargin: '200px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [reduced]);

  if (reduced) return <img src={still} alt={alt} className={className} style={style} loading="lazy" />;

  return (
    <video
      ref={ref}
      className={className}
      style={style}
      poster={still}
      muted
      loop
      playsInline
      preload="none"
      aria-label={alt || undefined}
      aria-hidden={alt ? undefined : true}
      {...video}
    >
      {half && <source media={STACKED_QUERY} src={src.replace(/\.mp4$/, '-half.mp4')} type="video/mp4" />}
      <source src={src} type="video/mp4" />
    </video>
  );
};
