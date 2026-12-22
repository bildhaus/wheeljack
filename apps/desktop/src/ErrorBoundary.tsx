import { Component, type ErrorInfo, type ReactNode } from "react";
import { closeAfterFlush } from "./core";
import { Button } from "./components/ui/button";
import { logShellError } from "./shellErrors";

interface ErrorBoundaryProps {
  /** Names the failing area in the local error log. */
  source: string;
  children: ReactNode;
  fallback: (error: unknown, retry: () => void) => ReactNode;
}

/** Keeps a render error inside the area that threw it. */
export class ErrorBoundary extends Component<ErrorBoundaryProps, { failed: boolean; error?: unknown }> {
  state: { failed: boolean; error?: unknown } = { failed: false };

  static getDerivedStateFromError(error: unknown) {
    return { failed: true, error };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    logShellError(this.props.source, error, info.componentStack);
  }

  retry = () => this.setState({ failed: false, error: undefined });

  render() {
    return this.state.failed ? this.props.fallback(this.state.error, this.retry) : this.props.children;
  }
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The whole window failed. It has no native title bar, so this supplies drag and close. */
export function AppErrorFallback({ error }: { error: unknown }) {
  return (
    <main className="wj-error-fallback wj-error-fallback-app" role="alert" data-tauri-drag-region>
      <strong>wheeljack’s window stopped responding</strong>
      <p>Your agents and terminals are still running. Reload to reconnect to them.</p>
      <code>{errorText(error)}</code>
      <div>
        <Button size="sm" onClick={() => window.location.reload()}>Reload window</Button>
        <Button size="sm" variant="outline" onClick={() => void closeAfterFlush()}>Quit wheeljack</Button>
      </div>
    </main>
  );
}

export function SurfaceErrorFallback({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <main className="wj-error-fallback" role="alert">
      <strong>This page couldn’t be displayed</strong>
      <p>The rest of wheeljack is unaffected. Try again, or open another page.</p>
      <code>{errorText(error)}</code>
      <div><Button size="sm" onClick={onRetry}>Try again</Button></div>
    </main>
  );
}

export function PaneErrorFallback({ title, running, error, onRetry, onClose }: {
  title: string;
  running: boolean;
  error: unknown;
  onRetry: () => void;
  onClose: () => void;
}) {
  return (
    <article className="pane wj-error-fallback" role="alert">
      <strong>{title} couldn’t be displayed</strong>
      {running && <p>Its session is still running.</p>}
      <code>{errorText(error)}</code>
      <div>
        <Button size="sm" onClick={onRetry}>Reload pane</Button>
        <Button size="sm" variant="outline" onClick={onClose}>Close pane</Button>
      </div>
    </article>
  );
}
