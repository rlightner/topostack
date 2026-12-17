import { execFileSync, spawnSync } from "node:child_process";
import { constants, copyFileSync, lstatSync, mkdirSync, realpathSync } from "node:fs";
import { basename, dirname, join } from "node:path";

function hasDirectoryParents(root, relativePath) {
  let parent = root;
  const parts = relativePath.split("/");
  parts.pop();
  for (const part of parts) {
    parent = join(parent, part);
    const entry = lstatSync(parent, { throwIfNoEntry: false });
    if (!entry) return true;
    if (!entry.isDirectory()) return false;
  }
  return true;
}

function copyWorktreeEnv(sourcePath, worktreePath) {
  const source = realpathSync(sourcePath);
  const worktree = realpathSync(worktreePath);
  if (source === worktree) return;

  // Git reports ignored directories as single entries, so we skip their contents.
  const ignoredPaths = execFileSync("git", [
    "ls-files", "--others", "--ignored", "--exclude-standard", "--directory", "-z",
  ], { cwd: source, encoding: "utf8" });

  for (const relativePath of ignoredPaths.split("\0")) {
    const name = basename(relativePath);
    if (relativePath.endsWith("/") || (name !== ".env" && !name.startsWith(".env."))) continue;

    const from = join(source, relativePath);
    const to = join(worktree, relativePath);
    if (!lstatSync(from, { throwIfNoEntry: false })?.isFile()) continue;

    // A branch may contain a symlink or a file where the source has a directory.
    if (!hasDirectoryParents(worktree, relativePath)) continue;

    const ignored = spawnSync("git", ["check-ignore", "--quiet", "--", relativePath], {
      cwd: worktree,
      stdio: "inherit",
    });
    if (ignored.status === 1) continue;
    if (ignored.status !== 0) {
      throw ignored.error ?? new Error(`Could not check Git ignore rules for ${relativePath}`);
    }

    mkdirSync(dirname(to), { recursive: true });
    try {
      copyFileSync(from, to, constants.COPYFILE_EXCL);
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
    }
  }
}

const source = process.argv[2] ?? process.env.T3CODE_PROJECT_ROOT;
const worktree = process.argv[3] ?? process.env.T3CODE_WORKTREE_PATH;
if (!source || !worktree) {
  console.error("Usage: node scripts/dev/copy-worktree-env.mjs <source checkout> <new worktree>");
  process.exitCode = 1;
} else {
  copyWorktreeEnv(source, worktree);
}
