import type { DispatchStatus, FoodOrderStatus } from '@/types/crm';

/**
 * Guest-facing status chips, mapped from the existing statuses: food orders and celebrations
 * (foodOrders), cabs (dispatchRequests) and service requests.
 */
export type ChipTone = 'waiting' | 'working' | 'done' | 'stopped';
export type RequestStatusName = 'received' | 'in_progress' | 'done' | 'declined';

export const REQUEST_TONES: Record<RequestStatusName, ChipTone> = { received: 'waiting', in_progress: 'working', done: 'done', declined: 'stopped' };

export function orderChip(status: FoodOrderStatus, isCelebration: boolean): { key: string; tone: ChipTone } {
  switch (status) {
    case 'pending_manager_approval':
    case 'pending':
      return { key: 'orderStatus.awaiting', tone: 'waiting' };
    case 'accepted_kitchen':
    case 'preparing':
      return isCelebration ? { key: 'orderStatus.confirmed', tone: 'working' } : { key: 'orderStatus.preparing', tone: 'working' };
    case 'out_for_delivery':
      return { key: 'orderStatus.onTheWay', tone: 'working' };
    case 'delivered':
      return { key: 'orderStatus.delivered', tone: 'done' };
    default:
      return { key: 'orderStatus.cancelled', tone: 'stopped' };
  }
}

export function rideChip(status: DispatchStatus): { key: string; tone: ChipTone } {
  switch (status) {
    case 'pending_confirmation':
      return { key: 'orderStatus.awaiting', tone: 'waiting' };
    case 'confirmed_dispatched':
      return { key: 'orderStatus.confirmed', tone: 'working' };
    case 'in_transit':
      return { key: 'orderStatus.onTheWay', tone: 'working' };
    case 'completed':
      return { key: 'orderStatus.completed', tone: 'done' };
    default:
      return { key: 'orderStatus.cancelled', tone: 'stopped' };
  }
}
