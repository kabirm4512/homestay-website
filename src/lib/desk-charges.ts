import type { CRMBooking, StaffRole } from '@/types/crm';

/**
 * Items a manager adds to a guest's bill from the CRM (food, transfers, rentals,
 * celebrations and other catalogue add-ons). They go through the same server path as the guest's own orders, so
 * prices always come from the live catalogue; these are the extra desk rules.
 */

/** Managers and admins may add items for a guest. Kitchen accounts may not. */
export function canAddDeskCharges(role: StaffRole | undefined | null): boolean {
  return role === 'manager' || role === 'admin';
}

/**
 * Why items cannot be added to this booking from the desk, or null if they can.
 * Allowed for guests in-house, and for confirmed stays that have not ended yet.
 */
export function deskChargeProblem(booking: Pick<CRMBooking, 'bookingStatus' | 'checkOutDate'>, today: string): string | null {
  if (booking.bookingStatus === 'checked_in') return null;
  if (booking.bookingStatus === 'confirmed') {
    return booking.checkOutDate >= today ? null : 'This stay has already ended. Items can only be added to in-house or upcoming bookings.';
  }
  if (booking.bookingStatus === 'hold') return 'Confirm this booking before adding items to its bill.';
  return 'Items can only be added to in-house or upcoming bookings.';
}

export type DeskItemKind = 'food' | 'transfer' | 'rental' | 'celebration';

/** What the CRM sends for each kind. No prices: the server looks them up. */
export type DeskItemInput =
  | {
      kind: 'food';
      bookingId: string;
      items: { menuItemId: string; quantity: number; itemNotes?: string }[];
      notes?: string;
      /** A food bill at checkout for food already served: billed, not sent to the kitchen. */
      manualBill?: boolean;
    }
  /** A catalogue add-on (celebration, room heater…); quantity is units, or nights for a per-night item. */
  | { kind: 'celebration'; bookingId: string; celebrationId: string; quantity?: number; notes?: string }
  | {
      kind: 'transfer';
      bookingId: string;
      routeId: string;
      vehicleTier: 'wagonr' | 'sedan' | 'suv';
      modifiers?: string[];
      pickupDatetime: string;
      pickupLocation?: string;
      destinationNotes?: string;
    }
  | {
      kind: 'rental';
      bookingId: string;
      rentalVehicleId: string;
      pickupDatetime: string;
      returnDatetime: string;
      pickupLocation?: string;
      destinationNotes?: string;
    };

/** The guest-ordering endpoint and body for a desk item (the same path the guest's own orders take). */
export function deskItemRequest(input: DeskItemInput): { url: string; body: Record<string, unknown> } {
  switch (input.kind) {
    case 'food':
      return {
        url: '/api/orders',
        body: {
          type: 'food_order',
          bookingId: input.bookingId,
          items: input.items.filter((i) => i.quantity > 0).map((i) => ({ menuItemId: i.menuItemId, quantity: i.quantity, itemNotes: i.itemNotes || undefined })),
          notes: input.notes || undefined,
          ...(input.manualBill ? { manualBill: true } : {}),
        },
      };
    case 'celebration':
      return {
        url: '/api/orders',
        body: { type: 'special_request', bookingId: input.bookingId, celebrationId: input.celebrationId, quantity: input.quantity && input.quantity > 1 ? input.quantity : undefined, notes: input.notes || undefined },
      };
    case 'transfer':
      return {
        url: '/api/guest/transport',
        body: {
          serviceType: 'point_to_point',
          bookingId: input.bookingId,
          routeId: input.routeId,
          vehicleTier: input.vehicleTier,
          modifiers: input.modifiers || [],
          pickupDatetime: input.pickupDatetime,
          pickupLocation: input.pickupLocation || undefined,
          destinationNotes: input.destinationNotes || undefined,
        },
      };
    case 'rental':
      return {
        url: '/api/guest/transport',
        body: {
          serviceType: 'vehicle_rental',
          bookingId: input.bookingId,
          rentalVehicleId: input.rentalVehicleId,
          pickupDatetime: input.pickupDatetime,
          returnDatetime: input.returnDatetime,
          pickupLocation: input.pickupLocation || undefined,
          destinationNotes: input.destinationNotes || undefined,
        },
      };
  }
}
