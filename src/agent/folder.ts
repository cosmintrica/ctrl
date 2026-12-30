// The folder that an AI or a terminal works in. By its name a person can tell two sessions
// apart, and CTRL finds the project in there.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join, relative, resolve } from "node:path";
import { isLocal } from "../core/commands";

export const workFolder = () => resolve(process.env.CLAUDE_PROJECT_DIR || process.cwd());

// A second copy of a repository has a name that says nothing, such as "new-menu-ab42de". Git
// writes into its file `.git` which one it is a copy of.
export function repositoryOf(folder: string): string {
  if (!isLocal(folder)) return folder; // an AI can name any, and nobody looks at those of other computers
  try {
    const [, first] = /^gitdir: (.+)[\\/]\.git[\\/]worktrees[\\/][^\\/]+\s*$/.exec(readFileSync(join(folder, ".git"), "utf8")) ?? [];
    return first ? resolve(folder, first) : folder;
  } catch {
    return folder; // it is no repository, or the first copy: there `.git` is a folder
  }
}

// Folders of Windows itself say nothing.
export function folderName(where = workFolder()): string {
  const folder = repositoryOf(where);
  const { SystemRoot, ProgramFiles, APPDATA, LOCALAPPDATA } = process.env;
  const dull = [SystemRoot, ProgramFiles, process.env["ProgramFiles(x86)"], APPDATA, LOCALAPPDATA];
  const inside = (parent?: string) => Boolean(parent) && !/^\.\.|:/.test(relative(parent!, folder));
  return folder === homedir() || dull.some(inside) ? "" : basename(folder);
}
