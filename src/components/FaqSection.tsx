import type { FaqItem } from '@/lib/seo/faq';

interface FaqSectionProps {
  faqs: FaqItem[];
  /** Section heading and label above it (the Bengali page passes its own). */
  heading?: string;
  eyebrow?: string;
}

/**
 * Questions travellers ask before booking, each answered in a sentence or two up front.
 * Rendered on the server from the same list as the FAQPage JSON-LD.
 */
export default function FaqSection({ faqs, heading = 'Frequently Asked Questions', eyebrow = 'Before You Book' }: FaqSectionProps) {
  if (!faqs.length) return null;
  return (
    <section id="faq" className="py-20 sm:py-28 bg-white border-t border-[#EBE5DA]" aria-labelledby="faq-heading">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center max-w-3xl mx-auto mb-14">
          <span className="text-xs font-bold uppercase tracking-widest text-[#142820] bg-[#142820]/5 border border-[#142820]/10 px-4 py-1.5 rounded-full inline-block mb-3 shadow-xs">
            {eyebrow}
          </span>
          <h2 id="faq-heading" className="text-3xl sm:text-4xl lg:text-5xl font-bold text-[#142820] font-serif tracking-tight leading-tight mb-4">
            {heading}
          </h2>
          <div className="w-16 h-0.5 bg-[#C85A32] mx-auto rounded-full mt-6" />
        </div>

        <div className="divide-y divide-[#EBE5DA] border-y border-[#EBE5DA]">
          {faqs.map((f) => (
            <div key={f.id} id={`faq-${f.id}`} className="py-6 sm:py-7">
              <h3 className="font-serif text-lg sm:text-xl font-bold text-[#142820] mb-2">{f.question}</h3>
              <p className="text-[15px] text-[#2F3D37] leading-relaxed">{f.answer}</p>
              {f.detail && <p className="text-sm text-[#5C6D66] leading-relaxed mt-2">{f.detail}</p>}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
