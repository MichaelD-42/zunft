// `.zunft/state/log/<name>/steps.jsonl`: one line when an item starts and one per decision of the loop. The state file
// keeps no history and goes when the item ends; this file stays, and the status page reads it.
import { appendFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { read } from "./brain.ts";
import type { Item, ParseError } from "./queue.ts";
import type { Step } from "./route.ts";
import { mask } from "./secrets.ts";

/** One CI command of a check, with the end of its output. */
export type CiRun = { command: string; ok: boolean; output: string };

export type Line = {
  /** ISO time. */
  at: string;
  /** The step that ended; null on the line that starts the item. */
  step: Step | null;
  /** Null when the item ended. */
  next: Step | null;
  /** The item as it was picked, on the line that starts it. */
  item?: Item | ParseError;
  /** The CI commands the step ran; absent when it ran no check. */
  ci?: CiRun[];
  /** Why a build did not count. */
  rejected?: string;
  closing?: string;
};

const file = (dir: string, name: string) => join(dir, "log", name, "steps.jsonl");

/** Appends one line. Each text is masked by itself: the mask runs to the next space, so on the whole line it would eat the JSON. */
export async function record(dir: string, name: string, line: Line): Promise<void> {
  await mkdir(join(dir, "log", name), { recursive: true });
  await appendFile(file(dir, name), `${JSON.stringify(line, (_, v) => (typeof v === "string" ? mask(v) : v))}\n`);
}

/** The parsed lines of a `.jsonl` file's text; a line cut off by a crash, or still being written, is left out. */
export function jsonLines(text: string): unknown[] {
  return text.split("\n").flatMap((l) => {
    try {
      return [JSON.parse(l)];
    } catch {
      return [];
    }
  });
}

export const readLines = async (dir: string, name: string): Promise<Line[]> => jsonLines((await read(file(dir, name))) ?? "") as Line[];
