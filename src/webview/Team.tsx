/** App Builder's team at work, above the message box: the plan's steps, who does each, and how far it is. */
import { useState } from "react";

import type { AppEvent, AppProjectDetail } from "../core/api";
import { act } from "./host";

type Run = NonNullable<AppProjectDetail["team"]>;

const AT_WORK: Array<Run["status"]> = ["pending", "running", "waiting"];

const ACTIVITIES: Record<NonNullable<AppEvent["activity"]>, string> = {
  reading: "is reading the app's files",
  researching: "is looking something up",
  writing: "is writing a part of the app",
  designing: "is updating the design",
  checking: "is checking the app's databases",
  working: "is using a tool",
};

const STEP_STATES: Record<Run["steps"][number]["status"], string> = {
  planned: "Not started",
  running: "In progress",
  succeeded: "Done",
  failed: "Failed",
  cancelled: "Cancelled",
};

function summary({ status, steps }: Run): string {
  const done = steps.filter((step) => step.status === "succeeded").length;
  if (status === "waiting") return "The team needs an answer from you";
  if (status === "succeeded") return "The team has finished";
  if (status === "cancelled") return "You stopped the team";
  if (!AT_WORK.includes(status)) return "The team could not finish";
  if (steps.length === 0) return "The team is planning the work";
  return `The team is at work: ${done} of ${steps.length} steps done`;
}

export function Team({
  team,
  activity,
  isReporting,
}: {
  team: Run | null;
  activity: Pick<AppEvent, "member" | "activity"> | null;
  isReporting: boolean;
}) {
  const [closedId, setClosedId] = useState<number | null>(null);
  if (!team || team.id === closedId) return null;
  const isAtWork = AT_WORK.includes(team.status);
  const isBusy = team.steps.some(
    ({ member, status }) => status === "running" && member === activity?.member,
  );
  return (
    <aside className="team" aria-label="App Builder's team">
      <div className="team-header">
        <strong role="status">{summary(team)}</strong>
        {isAtWork ? (
          <button
            type="button"
            className="link"
            onClick={() => act({ name: "cancelTeam" })}
          >
            Stop
          </button>
        ) : (
          <button
            type="button"
            className="link"
            onClick={() => setClosedId(team.id)}
          >
            Close
          </button>
        )}
      </div>
      {team.error && <p className="warning">{team.error}</p>}
      <ol>
        {team.steps.map(({ key, title, member, status }) => (
          <li key={key}>
            <span
              className={`dot ${status}`}
              role="img"
              aria-label={STEP_STATES[status]}
            />{" "}
            {title} <small>{member}</small>
          </li>
        ))}
      </ol>
      {isAtWork && isBusy && activity?.activity && (
        <p>
          The {activity.member} {ACTIVITIES[activity.activity]}.
        </p>
      )}
      {isReporting && <p>App Builder is writing to you about it…</p>}
    </aside>
  );
}
