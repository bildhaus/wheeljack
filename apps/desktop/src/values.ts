// Small readers for the untyped JSON objects the core returns.
import type { JsonObject } from "./types";

export function stringValue(value: JsonObject, key: string): string | undefined {
  return typeof value[key] === "string" ? value[key] : undefined;
}

export function numberValue(value: JsonObject, key: string): number | undefined {
  return typeof value[key] === "number" ? value[key] : undefined;
}

export function message(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}
