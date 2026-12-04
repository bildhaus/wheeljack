// Cross-language contract: every core command the WebView calls must exist in
// `Core::dispatch`. Commands are plain strings on both sides, so a rename or typo
// compiles on both and only fails when a user reaches that code path. Nothing at
// runtime in either test suite can observe this, which is why it reads source.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const sourceRoot = path.resolve(process.cwd(), "src");
const coreSource = readFileSync(
  path.resolve(process.cwd(), "../../crates/wheeljack-core/src/lib.rs"),
  "utf8",
);

function shellSources(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) return shellSources(target);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [target] : [];
  });
}

function dispatchedCommands(): Set<string> {
  const start = coreSource.indexOf("fn dispatch(&self, command: &str");
  const end = coreSource.indexOf("\n    fn ", start + 1);
  expect(start).toBeGreaterThan(-1);
  const body = coreSource.slice(start, end);
  // Arms look like `"name" => ...` or `"one" | "two" => ...`.
  const commands = new Set<string>();
  for (const arm of body.matchAll(/^\s*((?:"[a-z0-9_]+"\s*\|?\s*)+)=>/gm)) {
    for (const name of arm[1].matchAll(/"([a-z0-9_]+)"/g)) commands.add(name[1]);
  }
  return commands;
}

function calledCommands(): Map<string, string> {
  const calls = new Map<string, string>();
  for (const file of shellSources(sourceRoot)) {
    const source = readFileSync(file, "utf8");
    for (const call of source.matchAll(/\bcallCore\b[^("]*\(\s*"([a-z0-9_]+)"/g)) {
      if (!calls.has(call[1])) calls.set(call[1], path.relative(sourceRoot, file));
    }
  }
  return calls;
}

test("every core command the shell calls is dispatched by the core", () => {
  const dispatched = dispatchedCommands();
  const called = calledCommands();
  // Guard the extraction itself: a silent regex miss would pass vacuously.
  expect(dispatched.size).toBeGreaterThan(80);
  expect(called.size).toBeGreaterThan(60);
  expect(dispatched.has("terminal_search")).toBe(true);

  const missing = [...called]
    .filter(([command]) => !dispatched.has(command))
    .map(([command, file]) => `${command} (${file})`);
  expect(missing).toEqual([]);
});
