'use client';

import { Review } from '@/types';
import { Star, ExternalLink } from 'lucide-react';
import { displayableReviews } from '@/lib/site-content';

interface ReviewsSectionProps {
  reviews: Review[];
  googleBusinessUrl?: string;
}

/**
 * Guest reviews. No rating, review count or score is shown here unless it comes from real
 * reviews: our Google reviews live on Google, so we link there instead of quoting numbers
 * that would go stale (or be wrong). Sample reviews from the first website build are hidden.
 */
export default function ReviewsSection({
  reviews,
  googleBusinessUrl = 'https://share.google/ufeIhNLjkk7qoPffW',
}: ReviewsSectionProps) {
  const shown = displayableReviews(reviews);

  return (
    <section id="reviews" className="py-20 sm:py-28 bg-[#FAF8F5] border-t border-[#EBE5DA] relative overflow-hidden">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Section Header */}
        <div className="text-center max-w-3xl mx-auto mb-16">
          <span className="text-xs font-bold uppercase tracking-widest text-[#142820] bg-[#142820]/5 border border-[#142820]/10 px-4 py-1.5 rounded-full inline-block mb-3 shadow-xs">
            Guest Reviews
          </span>
          <h2 className="text-3xl sm:text-4xl lg:text-5xl font-bold text-[#142820] font-serif tracking-tight leading-tight mb-4">
            What do guests say about Savera Homestay?
          </h2>
          <p className="text-[#5C6D66] text-base sm:text-lg font-normal leading-relaxed">
            Guests who have stayed with us review us on Google. Read their reviews, with photos, on our Google Business Profile.
          </p>
          <div className="w-16 h-0.5 bg-[#C85A32] mx-auto rounded-full mt-6" />
        </div>

        {/* Google Reviews link */}
        <div className="bg-white rounded-3xl p-6 sm:p-10 shadow-[0_8px_30px_rgba(20,40,32,0.04)] border border-[#EBE5DA] mb-14 max-w-2xl mx-auto flex flex-col items-center text-center">
          <div className="flex items-center space-x-2 mb-4">
            <svg className="w-6 h-6" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
              />
              <path
                fill="#34A853"
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
              />
              <path
                fill="#FBBC05"
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
              />
              <path
                fill="#EA4335"
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
              />
            </svg>
            <span className="font-semibold text-gray-800 text-lg">Google Reviews</span>
          </div>
          <p className="text-sm text-[#5C6D66] leading-relaxed mb-5 max-w-md">
            Stayed with us? A short review on Google helps other travellers find Savera Homestay.
          </p>
          <a
            href={googleBusinessUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center space-x-2 bg-[#C85A32] hover:bg-[#B34D28] text-white font-semibold py-3 px-6 rounded-2xl shadow-[0_4px_14px_rgba(200,90,50,0.25)] transition-all text-sm"
          >
            <span>Read our reviews on Google</span>
            <ExternalLink className="w-4 h-4" />
          </a>
        </div>

        {/* Reviews Cards Grid (real guest reviews entered in Website Settings) */}
        {shown.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
            {shown.map((rev) => (
              <figure
                key={rev.id}
                className="bg-white p-6 rounded-3xl border border-[#EBE5DA] shadow-[0_4px_20px_rgba(20,40,32,0.03)] hover:shadow-[0_12px_30px_rgba(20,40,32,0.08)] hover:-translate-y-1 transition-all flex flex-col justify-between"
              >
                <div>
                  {/* Header: Stars & date */}
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center space-x-1 text-[#C5A059]" aria-label={`${rev.rating} out of 5`}>
                      {[...Array(5)].map((_, i) => (
                        <Star
                          key={i}
                          className={`w-3.5 h-3.5 ${
                            i < Math.floor(rev.rating) ? 'fill-current' : 'text-gray-300'
                          }`}
                        />
                      ))}
                    </div>
                    <span className="text-[11px] text-[#7B8B84] font-medium">{rev.review_date}</span>
                  </div>

                  {/* Review Text */}
                  <blockquote className="text-[#4A5752] text-sm leading-relaxed mb-6 font-serif italic">
                    &ldquo;{rev.review_text}&rdquo;
                  </blockquote>
                </div>

                {/* Author Info */}
                <figcaption className="pt-4 border-t border-[#EBE5DA] flex items-center space-x-3">
                  <div className="w-9 h-9 rounded-full bg-[#FAF8F5] text-[#142820] font-bold text-xs flex items-center justify-center border border-[#E5DEC9]">
                    {rev.author_name
                      .split(' ')
                      .map((n) => n[0])
                      .slice(0, 2)
                      .join('')}
                  </div>
                  <div>
                    <div className="font-semibold text-xs text-[#142820]">{rev.author_name}</div>
                    {rev.author_location && <p className="text-[11px] text-[#7B8B84]">{rev.author_location}</p>}
                  </div>
                </figcaption>
              </figure>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
