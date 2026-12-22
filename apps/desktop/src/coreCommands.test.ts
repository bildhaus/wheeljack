// `callCore` is checked at compile time against types generated from the core:
// the command must be one the core declares, and its payload and response come from
// its Rust request and response types. `tsc -b` verifies
// the expectations below; the function is never called.
import { callCore } from "./core";
import type { PromptDelivery, TerminalSearchResult } from "./types";

function compileTimeChecks() {
  // @ts-expect-error the core does not dispatch this command
  void callCore("not_a_command", {});
  // @ts-expect-error `query` is required by TerminalSearchRequest
  void callCore("terminal_search", { sessionId: "session" });
  // @ts-expect-error `sessionId` is a string
  void callCore("terminal_viewport", { sessionId: 7, displayOffset: 0 });
  // @ts-expect-error a request is sent under `req`
  void callCore("route_execute", { workspaceId: "canvas" });

  const typed: Promise<TerminalSearchResult> = callCore("terminal_search", { sessionId: "session", query: "needle" });
  const narrowed: Promise<PromptDelivery[]> = callCore("session_prompt_list", { sessionId: "session" });
  // @ts-expect-error the response type is not the caller's to choose
  const wrong: Promise<{ ok: boolean }> = callCore("settings_export", {});
  return [typed, narrowed, wrong];
}

test("callCore's compile-time contract is part of the type check", () => {
  expect(typeof compileTimeChecks).toBe("function");
});
