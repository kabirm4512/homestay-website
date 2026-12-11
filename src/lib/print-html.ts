/**
 * Opens the browser's print dialog for a bill page (people can also choose "Save as PDF").
 *
 * Receipt pages (html[data-receipt-mm]) are measured first and the page is set to exactly the
 * bill's length, so a thermal roll feeds only the paper the bill needs instead of a full page.
 */
export function printHtml(html: string): void {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  // Off-screen but with a real size, so the page lays out and can be measured.
  Object.assign(frame.style, { position: 'fixed', left: '-10000px', top: '0', width: '900px', height: '1200px', border: '0' });
  document.body.appendChild(frame);
  const win = frame.contentWindow;
  const doc = win?.document;
  if (!win || !doc) return;
  doc.open();
  doc.write(html);
  doc.close();

  const go = () => {
    const root = doc.documentElement;
    const widthMm = Number(root.getAttribute('data-receipt-mm'));
    if (widthMm) {
      const heightMm = Math.ceil((doc.body.scrollHeight * 25.4) / 96) + 4;
      const style = doc.createElement('style');
      style.textContent = `@page{size:${widthMm}mm ${Math.max(40, heightMm)}mm;margin:0}`;
      doc.head.appendChild(style);
    }
    win.focus();
    win.print();
    setTimeout(() => frame.remove(), 60_000);
  };
  // Wait for fonts so the measured height is the printed one.
  const fonts = (doc as Document & { fonts?: FontFaceSet }).fonts;
  setTimeout(() => (fonts ? fonts.ready.then(go, go) : go()), 150);
}
