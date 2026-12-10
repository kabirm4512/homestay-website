import { Bath, BedDouble, BellRing, Clock, Cloud, Droplets, Heater, Layers, Luggage, Phone, Sparkles, Tv, Wifi, Wrench, Zap } from 'lucide-react';
import type { RequestIcon } from '@/lib/stay/settings';

export const REQUEST_ICON_COMPONENTS: Record<RequestIcon, typeof Bath> = {
  sparkles: Sparkles,
  bath: Bath,
  bed: BedDouble,
  blanket: Layers,
  pillow: Cloud,
  heater: Heater,
  droplet: Droplets,
  zap: Zap,
  wifi: Wifi,
  tv: Tv,
  phone: Phone,
  luggage: Luggage,
  clock: Clock,
  wrench: Wrench,
  bell: BellRing,
};
