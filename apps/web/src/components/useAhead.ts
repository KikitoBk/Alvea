import { useEffect, useRef, useState } from 'react';

/** What was just chosen, ahead of its way through the database and back: two quick changes build on each other. */
export function useAhead<T extends string | null>(value: T): [T, (next: T) => void] {
  const [shown, setShown] = useState(value);
  const sent = useRef<T | null>(null);
  useEffect(() => {
    if (sent.current !== null && sent.current !== value) return; // an earlier one, on its way
    sent.current = null;
    setShown(value);
  }, [value]);
  return [
    shown,
    (next) => {
      setShown(next);
      sent.current = next === value ? null : next;
    },
  ];
}
