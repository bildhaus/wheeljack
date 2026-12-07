/**
 * One-shot commands from the shell to a single pane, such as "open find". Panes
 * own this kind of transient UI state, so the shell asks rather than holding a
 * flag per pane in its own state.
 */
export type PaneCommand = "terminal.find";

type Listener = (command: PaneCommand) => void;

const listeners = new Map<string, Set<Listener>>();

/** Returns false when no mounted pane was listening, so the caller can fall through. */
export function sendPaneCommand(nodeId: string, command: PaneCommand): boolean {
  const subscribers = listeners.get(nodeId);
  if (!subscribers?.size) return false;
  for (const listener of subscribers) listener(command);
  return true;
}

export function subscribePaneCommands(nodeId: string, listener: Listener): () => void {
  let subscribers = listeners.get(nodeId);
  if (!subscribers) {
    subscribers = new Set();
    listeners.set(nodeId, subscribers);
  }
  subscribers.add(listener);
  return () => {
    const current = listeners.get(nodeId);
    if (!current) return;
    current.delete(listener);
    if (current.size === 0) listeners.delete(nodeId);
  };
}
