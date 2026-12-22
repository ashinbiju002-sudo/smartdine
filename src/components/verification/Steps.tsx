import Link from "next/link";
import { Icon } from "../Icon";

export const STEP_LIST = [
  ["account", "Account"],
  ["contact", "Contact"],
  ["restaurant", "Restaurant"],
  ["documents", "Documents"],
  ["review", "Review"],
] as const;
export type StepName = (typeof STEP_LIST)[number][0];

/** Progress through the application. Steps are links once an account exists, so any part can be revisited. */
export function Steps({ current, done = [], linked }: { current: StepName; done?: StepName[]; linked?: boolean }) {
  const at = STEP_LIST.findIndex(([k]) => k === current);
  return (
    <nav aria-label="Application progress" className="vf-steps-wrap">
      <p className="vf-steps-now">
        Step {at + 1} of {STEP_LIST.length}: {STEP_LIST[at][1]}
      </p>
      <ol className="vf-steps">
        {STEP_LIST.map(([key, label], i) => {
          const complete = done.includes(key);
          const body = (
            <>
              <span className="vf-step-mark" aria-hidden>
                {complete && key !== current ? <Icon name="check" /> : i + 1}
              </span>
              <span className="vf-step-label">{label}</span>
              {complete ? <span className="sr-only"> (complete)</span> : null}
            </>
          );
          return (
            <li key={key} className={complete ? "is-done" : ""} aria-current={key === current ? "step" : undefined}>
              {linked && key !== "account" && key !== current ? <Link href={`/partner/onboarding?step=${key}`}>{body}</Link> : <span>{body}</span>}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
