/**
 * The bundled photos: what each one shows (for alt text) and whether a WebP copy exists.
 * Hero and About folders hold the same five pictures under different names.
 * Uploaded photos (/api/files/…) are not listed; callers fall back to their own alt text.
 */
const DESCRIPTIONS: Record<string, string> = {
  'himalayan-view-lounge': 'Lounge with a large window looking out at snow-capped Himalayan peaks, a tea set on the table',
  'mountain-window': 'Lounge with a large window looking out at snow-capped Himalayan peaks, a tea set on the table',
  'scenic-valley-balcony': 'Private balcony with a wicker chair overlooking forested Darjeeling hills',
  'balcony-view': 'Private balcony with a wicker chair overlooking forested Darjeeling hills',
  'spacious-balcony-room': 'Pine-panelled bedroom with a king bed and glass doors opening onto a balcony',
  'bedroom-suite': 'Pine-panelled bedroom with a king bed and glass doors opening onto a balcony',
  'tibetan-heritage-lounge': 'Lounge with a hand-painted Tibetan Buddhist mural, wicker armchairs and a leather sofa',
  'traditional-lounge': 'Lounge with a hand-painted Tibetan Buddhist mural, wicker armchairs and a leather sofa',
  'deluxe-bedroom-suite': 'Wood-panelled bedroom with a king bed, floral quilt and a sofa by the window',
};

const BUNDLED = /^\/images\/(hero|about)\/([a-z0-9-]+)\.jpg$/;

/** What a bundled photo shows, or null for other images. */
export function describePhoto(src: string): string | null {
  const m = BUNDLED.exec(src || '');
  return m ? DESCRIPTIONS[m[2]] || null : null;
}

/** The WebP copy of a bundled photo (generated next to the JPEG), or null. */
export function webpFor(src: string): string | null {
  const m = BUNDLED.exec(src || '');
  return m && DESCRIPTIONS[m[2]] ? src.replace(/\.jpg$/, '.webp') : null;
}
