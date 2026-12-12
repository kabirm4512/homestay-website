import { describe, expect, it } from 'vitest';
import { teamExpenses } from '@/lib/server/cashbook';
import type { Expense } from '@/types/crm';

const exp = (id: string, who: string, amount: number, date: string, extra: Partial<Expense> = {}) =>
  ({
    id,
    loggedById: who,
    loggedByName: who,
    amount,
    expenseDate: date,
    paymentMethod: 'cash',
    masterCategory: 'groceries',
    subTag: 'Vegetables',
    description: 'Vegetables',
    status: 'pending',
    createdAt: `${date}T05:00:00Z`,
    signedOffAt: `${date}T05:00:00Z`,
    ...extra,
  }) as Expense;

describe('team expenses', () => {
  const staff = [
    { id: 'm1', fullName: 'Asha', role: 'manager' },
    { id: 'm2', fullName: 'Bikram', role: 'manager' },
  ];
  it('totals each manager and the team for the period, leaving out voided and out-of-range entries', () => {
    const t = teamExpenses(
      [
        exp('e1', 'm1', 300, '2026-12-10'),
        exp('e2', 'm1', 200, '2026-12-11'),
        exp('e3', 'm2', 640, '2026-12-12'),
        exp('e4', 'm2', 999, '2026-12-12', { status: 'void', voidReason: 'duplicate' }),
        exp('e5', 'm2', 50, '2026-11-30'),
      ],
      staff,
      '2026-12-01',
      '2026-12-12'
    );
    expect(t.total).toBe(1140);
    expect(t.count).toBe(3);
    expect(t.managers).toEqual([
      { staffId: 'm2', name: 'Bikram', role: 'manager', total: 640, count: 1 },
      { staffId: 'm1', name: 'Asha', role: 'manager', total: 500, count: 2 },
    ]);
    expect(t.entries.map((e) => e.id)).toEqual(['e3', 'e4', 'e2', 'e1']);
    expect(t.entries.find((e) => e.id === 'e4')).toMatchObject({ status: 'void', voidReason: 'duplicate' });
    expect(Object.keys(t.entries[0])).not.toContain('receiptUrl');
  });
});
