// Opens the real `App` on a clean workspace. Test files mock "./core" with `coreMock`.
import { configure, render, screen, waitFor } from "@testing-library/react";
import { expect } from "vitest";
import { App } from "./App";
import { TooltipProvider } from "./components/ui/tooltip";
import { defaultOpsState, setOpsState } from "./state/opsStore";
import { setRuntimes } from "./state/runtimesStore";
import { setCanvas, setCanvases, setFocusedPaneId, setLayout, setLayoutMode, setNodes, setProject, setProjects } from "./state/workspaceStore";

// Each test renders the whole app and loads its surfaces lazily, which is slow on a
// busy machine. A failing expectation still fails; it only takes longer to give up.
configure({ asyncUtilTimeout: 10_000 });
vi.setConfig({ testTimeout: 40_000 });

/** Starts the app without waiting for a project: the first-run guide hides it. */
export function startApp(): void {
  localStorage.clear();
  setProjects([]); setProject(undefined); setCanvases([]); setCanvas(undefined); setNodes([]); setRuntimes({});
  setLayout(null); setLayoutMode("auto"); setFocusedPaneId(null); setOpsState(defaultOpsState());
  render(<TooltipProvider><App /></TooltipProvider>);
}

export async function openApp(): Promise<void> {
  startApp();
  await screen.findByRole("tab", { name: "Open canvas Canvas 1" });
  // The canvas tab shows before the Plan and panes have loaded.
  await waitFor(() => expect((screen.getByRole("button", { name: "New pane" }) as HTMLButtonElement).disabled).toBe(false));
}
