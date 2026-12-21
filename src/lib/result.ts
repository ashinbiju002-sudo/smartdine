export type Result<T = undefined> = { ok: true; value: T } | { ok: false; error: string };

export const ok = <T>(value: T): Result<T> => ({ ok: true, value });
export const fail = <T = never>(error: string): Result<T> => ({ ok: false, error });

/** Thrown inside a transaction to roll it back with a user-facing message. */
export class BusinessError extends Error {}
