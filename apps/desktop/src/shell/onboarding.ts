// Decides whether, and where, first-run onboarding starts.
import type { JsonObject, Project } from "../types";

export const DESKTOP_ONBOARDING_VERSION = 1;

export function resolveDesktopOnboardingVersion(
  settings: JsonObject,
  footprint: {
    migrated: boolean;
    projects: readonly unknown[];
    sessions: readonly unknown[];
    activity: readonly unknown[];
  },
): number {
  const marker = settings.desktopOnboardingVersion;
  if (typeof marker === "number" && Number.isInteger(marker) && marker >= 0) return marker;
  return footprint.migrated ||
    footprint.projects.length > 0 ||
    footprint.sessions.length > 0 ||
    footprint.activity.length > 0 ||
    Object.keys(settings).some((key) => key !== "workspace")
    ? DESKTOP_ONBOARDING_VERSION
    : 0;
}

export function desktopOnboardingStep(
  project: Pick<Project, "pathExists"> | undefined,
  adapterReady: boolean,
): 1 | 2 | 3 {
  if (!project || project.pathExists === false) return 1;
  return adapterReady ? 3 : 2;
}
