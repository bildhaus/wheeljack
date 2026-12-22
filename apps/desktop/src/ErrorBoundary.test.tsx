import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ErrorBoundary, PaneErrorFallback } from "./ErrorBoundary";

const core = vi.hoisted(() => ({ callCore: vi.fn(async () => null), closeAfterFlush: vi.fn() }));
vi.mock("./core", () => core);

beforeEach(() => {
  core.callCore.mockClear();
  // React reports caught render errors to the console as well.
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

test("a failing pane is contained, logged and can be reloaded or closed", async () => {
  const user = userEvent.setup();
  const onClose = vi.fn();
  let broken = true;
  function Pane() {
    if (broken) throw new Error("bad frame");
    return <p>Pane content</p>;
  }
  render(
    <>
      <p>Neighbour</p>
      <ErrorBoundary
        source="pane:terminal"
        fallback={(error, retry) => <PaneErrorFallback title="Shell" running error={error} onRetry={retry} onClose={onClose} />}
      >
        <Pane />
      </ErrorBoundary>
    </>,
  );
  expect(screen.getByText("Neighbour")).toBeTruthy();
  expect(screen.getByRole("alert").textContent).toContain("bad frame");
  expect(screen.getByText("Its session is still running.")).toBeTruthy();
  expect(core.callCore).toHaveBeenCalledWith("diagnostics_log_write", {
    source: "pane:terminal",
    message: expect.stringContaining("bad frame"),
  });

  await user.click(screen.getByRole("button", { name: "Close pane" }));
  expect(onClose).toHaveBeenCalledOnce();

  broken = false;
  await user.click(screen.getByRole("button", { name: "Reload pane" }));
  expect(screen.getByText("Pane content")).toBeTruthy();
});
