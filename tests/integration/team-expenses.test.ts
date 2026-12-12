/**
 * Managers see every manager's expense totals for a period (and all the entries), along with
 * their own cash book; other managers' collections stay private.
 *
 *   TEST_BASE_URL=http://localhost:3000 TEST_ADMIN_EMAIL=... TEST_ADMIN_PASSWORD=... \
 *   TEST_DATABASE_URL=postgres://... npx vitest run tests/integration/team-expenses.test.ts
 *
 * Never point this at the live site or database: it creates two manager accounts and expenses.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { todayInIST } from '@/lib/tariff-calculator';
import { ADMIN_EMAIL, ADMIN_PASSWORD, canRun, Client, testDb, uid } from './helpers';

const run = canRun ? describe : describe.skip;

run('Team expenses in the cash book (integration)', () => {
  const admin = new Client();
  const a = new Client();
  const b = new Client();
  const sql = canRun ? testDb() : (null as never);
  const staff: { id: string; fullName: string }[] = [];
  const expenseIds: string[] = [];
  const today = todayInIST();

  const newManager = async (client: Client, fullName: string) => {
    const email = `it-team-${uid()}@example.com`;
    const c = await admin.req('/api/staff', { method: 'POST', body: { fullName, email, role: 'manager', password: 'TempPass123' } });
    expect(c.status, c.json?.error).toBe(201);
    staff.push(c.json.staff);
    await client.signIn(email, 'TempPass123', 'TeamPass456!');
    return c.json.staff;
  };
  const log = async (client: Client, amount: number, subTag: string) => {
    const id = `exp-it-team-${uid()}`;
    const r = await client.req('/api/expenses', {
      method: 'POST',
      body: { id, amount, paymentMethod: 'cash', masterCategory: 'groceries', subTag, description: subTag, signOffConfirmed: true },
    });
    expect(r.status, r.json?.error).toBe(201);
    expenseIds.push(id);
  };

  beforeAll(async () => {
    await admin.signIn(ADMIN_EMAIL, ADMIN_PASSWORD, `${ADMIN_PASSWORD}-changed`);
    await newManager(a, 'IT Team Asha');
    await newManager(b, 'IT Team Bikram');
    await log(a, 300, 'Vegetables');
    await log(a, 200, 'Milk');
    await log(b, 640, 'Gas cylinder');
  });

  afterAll(async () => {
    if (expenseIds.length) await sql`delete from pms.records where collection = 'expenses' and id = any(${expenseIds})`;
    for (const s of staff) await admin.req(`/api/staff/${s.id}`, { method: 'DELETE' });
    await sql.end();
  });

  it('a manager sees each manager’s expense total and all entries, but only their own book', async () => {
    const r = await a.req(`/api/cashbook?from=${today}&to=${today}`);
    expect(r.status, r.json?.error).toBe(200);
    expect(r.json.managers.map((m: any) => m.staffId)).toEqual([staff[0].id]);
    const team = r.json.team;
    const mine = team.managers.find((m: any) => m.staffId === staff[0].id);
    const theirs = team.managers.find((m: any) => m.staffId === staff[1].id);
    expect(mine).toMatchObject({ total: 500, count: 2 });
    expect(theirs).toMatchObject({ total: 640, count: 1, name: 'IT Team Bikram' });
    expect(team.total).toBeGreaterThanOrEqual(1140);
    const gas = team.entries.find((e: any) => e.label === 'Gas cylinder' && e.staffId === staff[1].id);
    expect(gas).toMatchObject({ amount: 640, method: 'cash', status: 'live' });
    expect(gas).not.toHaveProperty('receiptUrl');
    // No other manager's collections or cash in hand
    expect(JSON.stringify(r.json.managers)).not.toContain(staff[1].id);
  });

  it('the admin gets the same team view', async () => {
    const r = await admin.req(`/api/cashbook?from=${today}&to=${today}`);
    expect(r.status).toBe(200);
    expect(r.json.team.managers.find((m: any) => m.staffId === staff[1].id)).toMatchObject({ total: 640 });
  });
});
