import type { CoreEventEnvelope } from "../types";

/**
 * Lets a surface follow the core events it cares about without `App` relaying them
 * through props. Every envelope from the core channel is published here first.
 */
type Listener = (envelope: CoreEventEnvelope) => void;

const listeners = new Map<string, Set<Listener>>();

export function publishCoreEvent(envelope: CoreEventEnvelope): void {
  listeners.get(envelope.event)?.forEach((listener) => listener(envelope));
}

export function subscribeCoreEvent(event: string, listener: Listener): () => void {
  const subscribers = listeners.get(event) ?? new Set<Listener>();
  listeners.set(event, subscribers.add(listener));
  return () => {
    subscribers.delete(listener);
    if (!subscribers.size && listeners.get(event) === subscribers) listeners.delete(event);
  };
}
