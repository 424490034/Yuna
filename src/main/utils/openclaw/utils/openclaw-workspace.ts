/**
 * OpenClaw workspace context utilities.
 *
 * All file I/O is async (fs/promises) to avoid blocking the Electron
 * main thread.
 */
import { access, readFile, writeFile, readdir, mkdir, unlink } from 'fs/promises';
import { constants } from 'fs';
import { join } from 'path';
import { homedir } from 'os';
import { logger } from './logger';
import { getResourcesDir } from './paths';

const YUANX_BEGIN = '<!-- yuanx:begin -->';
const YUANX_END = '<!-- yuanx:end -->';

// ── Helpers ──────────────────────────────────────────────────────

async function fileExists(p: string): Promise<boolean> {
  try { await access(p, constants.F_OK); return true; } catch { return false; }
}

async function ensureDir(dir: string): Promise<void> {
  if (!(await fileExists(dir))) {
    await mkdir(dir, { recursive: true });
  }
}

// ── Pure helpers (no I/O) ────────────────────────────────────────

/**
 * Merge a YuanX context section into an existing file's content.
 * If markers already exist, replaces the section in-place.
 * Otherwise appends it at the end.
 */
export function mergeYuanXSection(existing: string, section: string): string {
  const wrapped = `${YUANX_BEGIN}\n${section.trim()}\n${YUANX_END}`;
  const beginIdx = existing.indexOf(YUANX_BEGIN);
  const endIdx = existing.indexOf(YUANX_END);
  if (beginIdx !== -1 && endIdx !== -1) {
    return existing.slice(0, beginIdx) + wrapped + existing.slice(endIdx + YUANX_END.length);
  }
  return existing.trimEnd() + '\n\n' + wrapped + '\n';
}

// ── Workspace directory resolution ───────────────────────────────

/**
 * Collect all unique workspace directories from the openclaw config:
 * the defaults workspace, each agent's workspace, and any workspace-*
 * directories that already exist under ~/.openclaw/.
 */
async function resolveAllWorkspaceDirs(): Promise<string[]> {
  const openclawDir = join(homedir(), '.openclaw');
  const dirs = new Set<string>();

  const configPath = join(openclawDir, 'openclaw.json');
  try {
    if (await fileExists(configPath)) {
      const config = JSON.parse(await readFile(configPath, 'utf-8'));

      const defaultWs = config?.agents?.defaults?.workspace;
      if (typeof defaultWs === 'string' && defaultWs.trim()) {
        dirs.add(defaultWs.replace(/^~/, homedir()));
      }

      const agents = config?.agents?.list;
      if (Array.isArray(agents)) {
        for (const agent of agents) {
          const ws = agent?.workspace;
          if (typeof ws === 'string' && ws.trim()) {
            dirs.add(ws.replace(/^~/, homedir()));
          }
        }
      }
    }
  } catch {
    // ignore config parse errors
  }

  // We intentionally do NOT scan ~/.openclaw/ for any directory starting
  // with 'workspace'. Doing so causes a race condition where a recently deleted
  // agent's workspace (e.g., workspace-code23) is found and resuscitated by
  // the context merge routine before its deletion finishes. Only workspaces
  // explicitly declared in openclaw.json should be seeded.

  if (dirs.size === 0) {
    dirs.add(join(openclawDir, 'workspace'));
  }

  return [...dirs];
}

// ── Bootstrap file repair ────────────────────────────────────────

/**
 * Detect and remove bootstrap .md files that contain only YuanX markers
 * with no meaningful OpenClaw content outside them.
 */
export async function repairYuanXOnlyBootstrapFiles(): Promise<void> {
  const workspaceDirs = await resolveAllWorkspaceDirs();
  for (const workspaceDir of workspaceDirs) {
    if (!(await fileExists(workspaceDir))) continue;

    let entries: string[];
    try {
      entries = (await readdir(workspaceDir)).filter((f) => f.endsWith('.md'));
    } catch {
      continue;
    }

    for (const file of entries) {
      const filePath = join(workspaceDir, file);
      let content: string;
      try {
        content = await readFile(filePath, 'utf-8');
      } catch {
        continue;
      }
      const beginIdx = content.indexOf(YUANX_BEGIN);
      const endIdx = content.indexOf(YUANX_END);
      if (beginIdx === -1 || endIdx === -1) continue;

      const before = content.slice(0, beginIdx).trim();
      const after = content.slice(endIdx + YUANX_END.length).trim();
      if (before === '' && after === '') {
        try {
          await unlink(filePath);
          logger.info(`Removed YuanX-only bootstrap file for re-seeding: ${file} (${workspaceDir})`);
        } catch {
          logger.warn(`Failed to remove YuanX-only bootstrap file: ${filePath}`);
        }
      }
    }
  }
}

// ── Context merging ──────────────────────────────────────────────

/**
 * Merge YuanX context snippets into workspace bootstrap files that
 * already exist on disk.  Returns the number of target files that were
 * skipped because they don't exist yet.
 */
async function mergeYuanXContextOnce(): Promise<number> {
  const contextDir = join(getResourcesDir(), 'context');
  if (!(await fileExists(contextDir))) {
    logger.debug('YuanX context directory not found, skipping context merge');
    return 0;
  }

  let files: string[];
  try {
    files = (await readdir(contextDir)).filter((f) => f.endsWith('.yuanx.md'));
  } catch {
    return 0;
  }

  const workspaceDirs = await resolveAllWorkspaceDirs();
  let skipped = 0;

  for (const workspaceDir of workspaceDirs) {
    await ensureDir(workspaceDir);

    for (const file of files) {
      const targetName = file.replace('.yuanx.md', '.md');
      const targetPath = join(workspaceDir, targetName);

      if (!(await fileExists(targetPath))) {
        logger.debug(`Skipping ${targetName} in ${workspaceDir} (file does not exist yet, will be seeded by gateway)`);
        skipped++;
        continue;
      }

      const section = await readFile(join(contextDir, file), 'utf-8');
      const existing = await readFile(targetPath, 'utf-8');

      const merged = mergeYuanXSection(existing, section);
      if (merged !== existing) {
        await writeFile(targetPath, merged, 'utf-8');
        logger.info(`Merged YuanX context into ${targetName} (${workspaceDir})`);
      }
    }
  }

  return skipped;
}

const RETRY_INTERVAL_MS = 2000;
const MAX_RETRIES = 15;

/**
 * Ensure YuanX context snippets are merged into the openclaw workspace
 * bootstrap files.
 */
export async function ensureYuanXContext(): Promise<void> {
  let skipped = await mergeYuanXContextOnce();
  if (skipped === 0) return;

  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    await new Promise((r) => setTimeout(r, RETRY_INTERVAL_MS));
    skipped = await mergeYuanXContextOnce();
    if (skipped === 0) {
      logger.info(`YuanX context merge completed after ${attempt} retry(ies)`);
      return;
    }
    logger.debug(`YuanX context merge: ${skipped} file(s) still missing (retry ${attempt}/${MAX_RETRIES})`);
  }

  logger.warn(`YuanX context merge: ${skipped} file(s) still missing after ${MAX_RETRIES} retries`);
}

/**
 * 从 AGENTS.md 内容中移除 "## First Run" 段落
 * OpenClaw Gateway 在 AGENTS.md 中种子此段落，对 YuanX 管理的工作区不必要
 */
export function stripFirstRunSection(content: string): string {
  const firstRunHeader = '## First Run';
  const headerIdx = content.indexOf(firstRunHeader);
  if (headerIdx === -1) return content;

  // 查找下一个 ## 标题的位置，作为 First Run 段落的结束
  const afterHeader = content.slice(headerIdx + firstRunHeader.length);
  const nextHeaderMatch = afterHeader.match(/\n## /);
  if (nextHeaderMatch) {
    const endIdx = headerIdx + firstRunHeader.length + nextHeaderMatch.index!;
    return content.slice(0, headerIdx).trimEnd() + '\n' + content.slice(endIdx).trimStart();
  }

  // 没有下一个标题，移除到文件末尾
  return content.slice(0, headerIdx).trimEnd() + '\n';
}

/**
 * 移除 OpenClaw 的 chat-first BOOTSTRAP.md 文件
 * YuanX 作为桌面应用有默认身份，不需要 OpenClaw 的 chat-first 个性化脚本
 * Gateway 种子常规工作区文件后，删除 BOOTSTRAP.md 使会话正常启动
 */
export async function removeChatFirstBootstrapFiles(): Promise<void> {
  const workspaceDirs = await resolveAllWorkspaceDirs();
  for (const workspaceDir of workspaceDirs) {
    const bootstrapPath = join(workspaceDir, 'BOOTSTRAP.md');
    if (!(await fileExists(bootstrapPath))) continue;
    await unlink(bootstrapPath);
    logger.info(`Removed chat-first bootstrap file from YuanX workspace (${workspaceDir})`);
  }
}
