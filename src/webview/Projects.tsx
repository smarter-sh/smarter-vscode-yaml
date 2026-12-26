/** The person's App Builder projects, the one that they worked on last first. */
import type { AppProject } from "../core/api";
import { act } from "./host";

const STATUSES: Record<AppProject["status"], string> = {
  designing: "In design",
  new: "Not applied yet",
  modified: "Changed since it was applied",
  applied: "Applied",
};

export function Projects({ projects }: { projects: AppProject[] }) {
  return (
    <div className="projects">
      <button type="button" onClick={() => act({ name: "createProject" })}>
        New App
      </button>
      {projects.length === 0 && (
        <p>
          You have no apps yet. Start one, and tell App Builder what it should
          do.
        </p>
      )}
      <ul>
        {projects.map(({ id, name, description, status, workedOnAt }) => (
          <li key={id}>
            <button
              type="button"
              className="project"
              onClick={() => act({ name: "openProject", id })}
            >
              <strong>{name}</strong>
              {description && <span>{description}</span>}
              <small>
                {STATUSES[status]} · {new Date(workedOnAt).toLocaleDateString()}
              </small>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
