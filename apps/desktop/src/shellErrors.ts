import { callCore } from "./core";

/** Adds a WebView error to the core's local log. Never throws: this is the last resort. */
export function logShellError(source: string, error: unknown, componentStack?: string | null): void {
  const text = error instanceof Error ? error.stack || `${error.name}: ${error.message}` : String(error);
  const message = componentStack ? `${text} | in ${componentStack.trim()}` : text;
  // The core is unreachable when the failure is the connection itself.
  void callCore("diagnostics_log_write", { source, message }).catch(() => undefined);
}

/** Logs errors that no component or caller handled. */
export function installShellErrorLogging(): void {
  window.addEventListener("error", (event) => logShellError("window", event.error ?? event.message));
  window.addEventListener("unhandledrejection", (event) => logShellError("promise", event.reason));
}
