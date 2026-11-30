/**
 * The clock the challenge screens read.
 *
 * C-9 and the "what waits" rows put a time left on screen ("Closes in 21 h",
 * "23 h left"), counted down from the server's own end time. Nothing here
 * holds a deadline: it only re-renders, so the copy that formats the gap is
 * read again.
 *
 * Every other screen reads `new Date()` once per render, which is right for
 * a line that does not change while you look at it.
 */
import { useEffect, useState } from 'react';

/** The frame writes hours and minutes, so a minute is the finest step shown. */
export const MINUTE_MS = 60_000;

/**
 * The current moment, refreshed every `everyMs`. The first value is taken on
 * mount, so two screens mounted at different times do not share a stale one.
 */
export function useNow(everyMs: number = MINUTE_MS): Date {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), everyMs);

    return () => clearInterval(timer);
  }, [everyMs]);

  return now;
}
