/**
 * Guest app screenshots: every tab of /stay at 360×780 and 430×932 (plus Bengali and Hindi
 * for the main screens), failing if any page scrolls sideways.
 *
 *   TEST_BASE_URL=http://localhost:3000 TEST_ADMIN_EMAIL=... TEST_ADMIN_PASSWORD=... \
 *   TEST_DATABASE_URL=postgres://... npx tsx scripts/guest-app-screenshots.mts [outDir]
 *
 * Like the integration tests it creates test bookings (rooms 881–883) with stay links, so run
 * it only against a local or staging copy, never the live site. Screenshots go to
 * test-results/guest-app/ (ignored by git) unless another folder is given.
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium, type Page } from 'playwright';
import { ADMIN_EMAIL, ADMIN_PASSWORD, BASE, canRun, Client, clearRooms, deskBooking, ensureTestRoom, insertBooking, removeTestRoom, testDb } from '../tests/integration/helpers';
import { addCalendarDays, todayInIST } from '../src/lib/tariff-calculator';

const VIEWPORTS = [
  { width: 360, height: 780 },
  { width: 430, height: 932 },
];
type Phase = 'pre_arrival' | 'in_house' | 'departed';
const ROOMS: Record<Phase, number> = { pre_arrival: 881, in_house: 882, departed: 883 };
const PAGES: Record<Phase, string[]> = {
  pre_arrival: ['/stay', '/stay/check-in', '/stay/explore', '/stay/dine', '/stay/requests', '/stay/me', '/stay/rules'],
  in_house: ['/stay', '/stay/explore', '/stay/dine', '/stay/dine/cart', '/stay/requests', '/stay/me', '/stay/me?view=bill', '/stay/check-in', '/stay/rules', 'OFFER'],
  departed: ['/stay', '/stay/me', '/stay/me?view=bill'],
};
const TRANSLATED = new Set(['/stay', '/stay/check-in', '/stay/requests', '/stay/dine', '/stay/me']);

async function makeStay(admin: Client, sql: ReturnType<typeof testDb>, phase: Phase): Promise<{ id: string; path: string; roomId: string }> {
  const today = todayInIST();
  const roomNumber = ROOMS[phase];
  const roomId = `room-shot-${roomNumber}`;
  await ensureTestRoom(admin, roomId, roomNumber, `Screenshot Room ${roomNumber}`);
  await clearRooms(sql, [roomId]);
  const dates: Record<Phase, [string, string, 'confirmed' | 'checked_in' | 'checked_out']> = {
    pre_arrival: [addCalendarDays(today, 5), addCalendarDays(today, 8), 'confirmed'],
    in_house: [addCalendarDays(today, -1), addCalendarDays(today, 2), 'checked_in'],
    departed: [addCalendarDays(today, -4), addCalendarDays(today, -1), 'checked_out'],
  };
  const [checkIn, checkOut, status] = dates[phase];
  const id = `bk-shot-${phase}-${Date.now()}`;
  const record = deskBooking({
    id,
    roomId,
    roomNumber,
    checkInDate: checkIn,
    checkOutDate: checkOut,
    adultsCount: 2,
    childrenCount: 1,
    guest: { id: `g-${id}`, fullName: 'Ananya Chatterjee-Bhattacharya', phone: '9830012345', documentStatus: 'pending', totalLifetimeStays: 1 },
  } as never);
  await insertBooking(sql, record, status);
  const link = await admin.req('/api/stay-admin/links', { method: 'POST', body: { bookingId: id } });
  if (link.status !== 201) throw new Error(`Could not create a stay link (${link.status})`);
  return { id, path: link.json.path, roomId };
}

async function sidewaysOverflow(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const w = window.innerWidth;
    if (document.documentElement.scrollWidth > w) return `page is ${document.documentElement.scrollWidth}px wide`;
    // Anything poking out of the viewport that isn't inside its own horizontal scroller.
    for (const el of Array.from(document.querySelectorAll('body *'))) {
      const r = (el as HTMLElement).getBoundingClientRect();
      if (r.width === 0 || r.right <= w + 1) continue;
      let p: HTMLElement | null = el.parentElement;
      let scrolls = false;
      while (p) {
        const ox = getComputedStyle(p).overflowX;
        if (ox === 'auto' || ox === 'scroll' || ox === 'hidden') {
          scrolls = true;
          break;
        }
        p = p.parentElement;
      }
      if (!scrolls && getComputedStyle(el).position !== 'fixed') return `<${el.tagName.toLowerCase()} class="${(el as HTMLElement).className}"> ends at ${Math.round(r.right)}px`;
    }
    return null;
  });
}

async function main() {
  if (!canRun) {
    console.error('Set TEST_BASE_URL, TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD and TEST_DATABASE_URL first.');
    process.exit(2);
  }
  const out = path.resolve(process.argv[2] || 'test-results/guest-app');
  fs.mkdirSync(out, { recursive: true });
  const admin = new Client();
  await admin.signIn(ADMIN_EMAIL, ADMIN_PASSWORD, `${ADMIN_PASSWORD}-changed`);
  const sql = testDb();
  const stays: { phase: Phase; id: string; path: string; roomId: string }[] = [];
  const problems: string[] = [];
  let shots = 0;
  const browser = await chromium.launch();
  try {
    for (const phase of Object.keys(PAGES) as Phase[]) stays.push({ phase, ...(await makeStay(admin, sql, phase)) });
    const offer = (await new Client().req('/api/addons')).json; // warm the catalogue
    void offer;
    for (const stay of stays) {
      for (const vp of VIEWPORTS) {
        for (const lang of ['en', 'bn', 'hi'] as const) {
          const context = await browser.newContext({ viewport: vp, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
          await context.addCookies([{ name: 'savera_lang', value: lang, url: BASE }]);
          const page = await context.newPage();
          await page.goto(`${BASE}${stay.path}`, { waitUntil: 'networkidle' });
          for (let target of PAGES[stay.phase]) {
            if (lang !== 'en' && !TRANSLATED.has(target)) continue;
            if (target === 'OFFER') {
              const href = await page.goto(`${BASE}/stay`, { waitUntil: 'networkidle' }).then(() => page.locator('a[href^="/stay/offers/"]').first().getAttribute('href').catch(() => null));
              if (!href) continue;
              target = href;
            }
            const res = await page.goto(`${BASE}${target}`, { waitUntil: 'networkidle' });
            await page.waitForTimeout(300);
            const name = `${stay.phase}_${vp.width}_${lang}_${target.replace(/^\/stay\/?/, '').replace(/[^a-z0-9]+/gi, '-') || 'home'}.png`;
            await page.screenshot({ path: path.join(out, name), fullPage: true });
            shots++;
            if (!res || res.status() >= 400) problems.push(`${name}: HTTP ${res?.status()}`);
            const overflow = await sidewaysOverflow(page);
            if (overflow) problems.push(`${name}: scrolls sideways (${overflow})`);
          }
          await context.close();
        }
      }
    }
  } finally {
    await browser.close();
    for (const s of stays) await clearRooms(sql, [s.roomId]);
    for (const s of stays) await removeTestRoom(admin, s.roomId);
    await sql.end();
  }
  console.log(`${shots} screenshots in ${out}`);
  if (problems.length) {
    console.error(`\n${problems.length} problem(s):\n${problems.join('\n')}`);
    process.exit(1);
  }
  console.log('No page scrolls sideways.');
}

void main();
