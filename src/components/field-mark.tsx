import { Check, Droplets, Flame, Gauge, MapPin, School, Trees, Zap, type LucideIcon } from "lucide-react";

const ICONS: Record<string, LucideIcon> = {
  소방: Flame,
  건축: School,
  전기: Zap,
  가스: Gauge,
  설비: Droplets,
  교외시설: Trees,
  전체: Check,
};

export function FieldMark({ field, size = 20 }: { field: string; size?: number }) {
  const Icon = ICONS[field] || MapPin;
  return <Icon size={size} strokeWidth={2} aria-hidden />;
}
