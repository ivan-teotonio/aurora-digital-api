import { timingSafeEqual } from 'node:crypto';

/**
 * Compares two secrets without leaking their contents through response timing.
 */
export function secureEquals(provided: string, expected: string): boolean {
  const providedBuffer = Buffer.from(provided);
  const expectedBuffer = Buffer.from(expected);

  return (
    providedBuffer.length === expectedBuffer.length &&
    timingSafeEqual(providedBuffer, expectedBuffer)
  );
}
