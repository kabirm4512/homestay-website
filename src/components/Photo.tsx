/* eslint-disable @next/next/no-img-element */
import type { ImgHTMLAttributes } from 'react';
import { webpFor } from '@/lib/photos';

/**
 * <img> that serves the WebP copy of a bundled photo to browsers that support it (JPEG
 * otherwise). The <picture> wrapper is display: contents, so layout and classes are unchanged.
 */
export default function Photo({ src, alt, ...rest }: ImgHTMLAttributes<HTMLImageElement> & { src: string; alt: string }) {
  const webp = webpFor(src);
  if (!webp) return <img src={src} alt={alt} {...rest} />;
  return (
    <picture className="contents">
      <source type="image/webp" srcSet={webp} />
      <img src={src} alt={alt} {...rest} />
    </picture>
  );
}
