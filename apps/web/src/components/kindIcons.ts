import type { PropertyKind } from '@alvea/model';
import { CalendarDays, CircleChevronDown, Hash, Link, ListChecks, MapPin, SquareCheck, Star, TextCursorInput, type LucideIcon } from 'lucide-react';

export const KIND_ICONS: Record<PropertyKind, LucideIcon> = {
  text: TextCursorInput,
  number: Hash,
  select: CircleChevronDown,
  multiSelect: ListChecks,
  checkbox: SquareCheck,
  date: CalendarDays,
  url: Link,
  rating: Star,
  place: MapPin,
};
