import { useCallback, useRef, useState } from 'react';
import { newKey } from '@/domain/engine';

/**
 * Wraps a submit handler with:
 * - a short simulated network delay so loading states are visible,
 * - a pending flag that disables the button (prevents double-clicks),
 * - a stable idempotency key per form instance, so a retried submission is a no-op in the engine.
 * Call `resetKey()` when the form is reused for a genuinely new submission.
 */
export function useSubmit(delay = 450) {
  const [pending, setPending] = useState(false);
  const keyRef = useRef(newKey());
  const inFlight = useRef(false);

  const submit = useCallback(
    async <T,>(fn: (key: string) => T): Promise<T | undefined> => {
      if (inFlight.current) return undefined;
      inFlight.current = true;
      setPending(true);
      try {
        await new Promise((r) => setTimeout(r, delay));
        return fn(keyRef.current);
      } finally {
        inFlight.current = false;
        setPending(false);
      }
    },
    [delay],
  );

  const resetKey = useCallback(() => {
    keyRef.current = newKey();
  }, []);

  return { pending, submit, resetKey, key: keyRef };
}
