import { after } from "next/server";

/**
 * Runs work after the response is sent. Serverless hosts freeze a function once it has responded, so an
 * un-awaited promise may never finish there; after() keeps it alive. Outside a request (scripts, tests)
 * it simply starts now. `work` must handle its own errors.
 */
export function inBackground(work: () => Promise<unknown>): void {
  try {
    after(work);
  } catch {
    void work();
  }
}
