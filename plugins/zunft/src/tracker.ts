// The tracker port: where ready items come from and where the factory's notes go. Every operation works on a
// checkout `dir` and is idempotent, so a rerun after a crash changes nothing more.
import type { Finding } from "./agent.ts";
import type { Item, ParseError } from "./queue.ts";

export type Defect = { name: string; title: string; doneWhen: string; cause: string };

export type Tracker = {
  /** The ready items, lowest name first; a malformed one as its parse error. */
  listReady(dir: string): Promise<(Item | ParseError)[]>;
  markShipped(dir: string, item: Item, sha: string): Promise<void>;
  /** `why` is one line; the note names it and the kept branch. */
  markStuck(dir: string, item: Item | ParseError, why: string): Promise<void>;
  fileFollowUp(dir: string, item: Item, finding: Finding): Promise<void>;
  fileDefect(dir: string, defect: Defect): Promise<void>;
};
