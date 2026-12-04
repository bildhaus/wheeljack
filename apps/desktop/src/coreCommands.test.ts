// `callCore` is checked at compile time against types generated from the core:
// the command must be one `Core::dispatch` handles, and a typed command's payload
// and response come from its Rust request and response types. `tsc -b` verifies
// the expectations below; the function is never called.
import { callCore } from "./core";
import type { TerminalSearchResult } from "./types";

function compileTimeChecks() {
  // @ts-expect-error the core does not dispatch this command
  void callCore("not_a_command", {});
  // @ts-expect-error `query` is required by TerminalSearchRequest
  void callCore("terminal_search", { sessionId: "session" });
  // @ts-expect-error `sessionId` is a string
  void callCore("terminal_viewport", { sessionId: 7, displayOffset: 0 });
  // @ts-expect-error a typed command's response type is not the caller's to choose
  void callCore<string>("terminal_search", { sessionId: "session", query: "needle" });

  const typed: Promise<TerminalSearchResult> = callCore("terminal_search", { sessionId: "session", query: "needle" });
  // Untyped commands still take the caller's word for the response.
  const untyped: Promise<{ ok: boolean }> = callCore<{ ok: boolean }>("settings_export", {});
  return [typed, untyped];
}

test("callCore's compile-time contract is part of the type check", () => {
  expect(typeof compileTimeChecks).toBe("function");
});
