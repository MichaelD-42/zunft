// Writes to `.brain/` files from code templates. Each write happens once, so a rerun after a crash adds nothing.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

export async function read(path: string): Promise<string | null> {
  try {
    return await readFile(path, "utf8");
  } catch (e) {
    // Stryker disable next-line ConditionalExpression: an unreadable file also fails the write that follows, so only the error differs
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
}

async function put(path: string, text: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, text);
}

/** Puts `- <entry>` above a list's newest `- ` line (a new file starts with `heading`), once. */
export async function addTopLine(path: string, entry: string, heading: string): Promise<void> {
  const lines = ((await read(path)) ?? `${heading}\n\n`).split("\n");
  const line = `- ${entry}`;
  if (lines.includes(line)) return;
  // With no list yet, findIndex gives -1: splice puts the line before the text's final newline.
  lines.splice(lines.findIndex((l) => l.startsWith("- ")), 0, line);
  await put(path, lines.join("\n"));
}

/** Appends `## <title>`, its text and its `factory:` line to `.brain/journal/<date>.md`, once. */
export async function addJournal(dir: string, date: string, title: string, text: string, factory: string): Promise<void> {
  const path = join(dir, ".brain", "journal", `${date}.md`);
  const journal = (await read(path)) ?? `# ${date}\n`;
  const entry = `\n## ${title}\n${text}\nfactory: ${factory}\n`;
  if (!journal.includes(entry)) await put(path, journal + entry);
}

/** Adds the capabilities line `- <date>: <capability>`, once. */
export const addCapability = (dir: string, date: string, capability: string) =>
  addTopLine(join(dir, ".brain", "capabilities.md"), `${date}: ${capability}`, "# Capabilities");
