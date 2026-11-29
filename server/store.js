import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

// Append-only JSON Lines files. Simple, easy to inspect, and fine for a pilot.
// For production, replace with a database behind the same two methods.
export function createStore(dir) {
  mkdirSync(dir, { recursive: true });
  const add = (file, obj) => appendFileSync(join(dir, file), JSON.stringify(obj) + "\n");
  return {
    addCallback: (obj) => add("callbacks.jsonl", obj),
    addHandoff: (obj) => add("handoffs.jsonl", obj),
  };
}
