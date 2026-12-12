import { getSql } from '../db';
import type { FoodOrder, TransportRequest } from '@/types/crm';
import type { ServiceRequestType } from '@/lib/stay/settings';
import { orderChip, REQUEST_TONES, rideChip, type ChipTone } from '@/lib/stay/status';
import { guestRequestView, listRequestsForBooking } from './requests';
import { isAddonOrderId, isRoomExtraOrderId } from '@/lib/addon-catalog';

/** My Stay → Orders: food, celebrations, cabs and service requests in one list, newest first. */
export interface TimelineItem {
  id: string;
  kind: 'food' | 'celebration' | 'addon' | 'ride' | 'request';
  title: string;
  /** When it was placed (ISO). */
  at: string;
  /** For a cab: when it is booked for (ISO or "YYYY-MM-DDTHH:MM"). For a request: "now" or HH:MM. */
  when?: string;
  amount: number | null;
  chipKey: string;
  tone: ChipTone;
  note?: string;
}

export async function loadTimeline(bookingIds: string[], types: ServiceRequestType[], dict: Record<string, string>): Promise<TimelineItem[]> {
  const sql = getSql();
  const [records, requests] = await Promise.all([
    sql<{ collection: string; data: FoodOrder | TransportRequest }[]>`
      select collection, data from pms.records
      where collection in ('foodOrders', 'dispatchRequests') and data->>'bookingId' = any(${bookingIds})
      order by seq desc limit 300`,
    listRequestsForBooking(bookingIds),
  ]);
  const items: TimelineItem[] = [];
  for (const r of records) {
    if (r.collection === 'foodOrders') {
      const o = r.data as FoodOrder;
      const celebration = isAddonOrderId(o.id);
      const chip = orderChip(o.status, celebration);
      items.push({
        id: o.id,
        kind: celebration ? (isRoomExtraOrderId(o.id) ? 'addon' : 'celebration') : 'food',
        title: celebration
          ? (o.items[0]?.itemName || 'Celebration').replace(/^(🎉|✨)\s*/, '') + ((o.items[0]?.quantity || 1) > 1 ? ` × ${o.items[0].quantity}` : '')
          : o.items.map((i) => `${i.quantity}× ${i.itemName}`).join(', '),
        at: o.createdAt,
        amount: o.totalAmount,
        chipKey: chip.key,
        tone: chip.tone,
        ...(o.status === 'cancelled' && o.rejectionReason ? { note: o.rejectionReason } : {}),
      });
    } else {
      const d = r.data as TransportRequest;
      const chip = rideChip(d.dispatchStatus);
      items.push({
        id: d.id,
        kind: 'ride',
        title: d.routeTitle || d.destinationNotes?.split('\n')[0] || 'Cab',
        at: d.createdAt,
        when: d.pickupDatetime,
        amount: d.quotedPrice || null,
        chipKey: chip.key,
        tone: chip.tone,
      });
    }
  }
  for (const r of requests) {
    const v = guestRequestView(r, types, dict);
    items.push({
      id: v.id,
      kind: 'request',
      title: v.label,
      at: v.createdAt,
      when: v.scheduledFor,
      amount: null,
      chipKey: `requestStatus.${v.status}`,
      tone: REQUEST_TONES[v.status],
      ...(v.status === 'declined' && v.declineReason ? { note: v.declineReason } : {}),
    });
  }
  return items.sort((a, b) => b.at.localeCompare(a.at));
}
