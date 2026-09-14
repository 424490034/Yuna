import Store from 'electron-store';
import { app, dialog, shell } from 'electron';
import { spawn } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs/promises';
import { existsSync as nodeFsExistsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { StoreStorageKey } from '../../../../consts';
import type { LogicFuncProps } from '../../router';
import {
  ATTACHMENT_RELPATH_PREFIX,
  getAttachmentDir,
} from '../../../aiRuntime/ide/chat/ideChatService';
import { clearGitContextCacheForRoot } from '../../../aiRuntime/ide/chat/gitContextBlock';
import {
  buildMemoryEntrypoint,
  MEMORY_DIR,
  MEMORY_ENTRYPOINT_NAME,
  scanMemoryTopicFiles,
} from '../../../aiRuntime/ide/memory/memdir';
import { migrateLegacyAutoSkillDirs } from '../../../aiRuntime/ide/chat/extractSkillsCore';
import { listDiskSkillsCompat } from '../../../aiRuntime/ide/chat/diskSkillsCompatCore';
import { getYunaWindowById } from '../../../routerWin/ide/yunaAppWindow';
import { getSoftwareInfo } from '../../utils/getAppToolPath';
import { lspService } from '../../../aiRuntime/ide/lsp/LspService';
import { resolveInRoot } from './workspacePath';
import {
  decodeTextBuffer,
  encodeTextBuffer,
} from '../../../aiRuntime/core/textEncoding';
import {
  DIR_LIST_MAX_ENTRIES,
  EDITOR_READ_MAX_BYTES,
  isLikelyBinaryBuffer,
  truncateWithTotal,
} from './workspaceGuardCore';
import {
  createSymbolIndexStore,
  extractSymbolsFromContent,
  matchSymbolHits,
  type SymbolEntry,
} from '../../../aiRuntime/ide/chat/symbolIndexCore';
import {
  isImagePath,
  probeImageMetaFromPath,
  type ComposerImageMetaDto,
} from './imageMetaUtil';

/** 递归列文件上限（防止超大仓库拖垮主进程） */
const MAX_LIST_FILES = 5000;
/** 文本预览默认字节上限（消费端可通过 args.maxBytes 覆盖） */
const MAX_PREVIEW_BYTES = 1_500_000;
/** 最近工作区列表上限 */
const MAX_RECENTS = 20;
/** 文件树扫描忽略的目录名（构建产物/依赖/隐私目录） */
const IGNORED_DIR_NAMES = new Set([
  'node_modules',
  '.git',
  'dist',
  'out',
  'build',
  'coverage',
  '.next',
  '.cache',
  '.yuna',
]);

/** 工作区磁盘技能固定目录（相对工作区根） */
const DISK_SKILLS_DIR = '.yuna/skills';

/** 用户级磁盘技能固定目录（相对用户主目录；与 agent 落盘引导路径一致） */
const USER_DISK_SKILLS_DIR = '.yuna/skills';

/** 工作区持久化快照（当前目录 + 最近列表） */
interface IdeWorkspaceSnapshot {
  root: string | null;
  recents: string[];
}

/** 空快照工厂（避免模块常量被调用方变异） */
const EMPTY_SNAPSHOT: () => IdeWorkspaceSnapshot = () => ({
  root: null,
  recents: [],
});

/** 工作区状态 electron-store（独立窗口共享） */
const workspaceStore = new Store<Record<string, unknown>>({
  name: 'ide-yuna-workspace',
});

/** 读取快照（缺省字段兜底，防历史脏数据缺键） */
function readSnapshot(): IdeWorkspaceSnapshot {
  const raw = workspaceStore.get(StoreStorageKey.IdeYunaWorkspaceStore) as
    | Partial<IdeWorkspaceSnapshot>
    | undefined;
  return {
    root: typeof raw?.root === 'string' && raw.root ? raw.root : null,
    recents: Array.isArray(raw?.recents)
      ? raw.recents
      : EMPTY_SNAPSHOT().recents,
  };
}

/** 写入快照 */
function writeSnapshot(snapshot: IdeWorkspaceSnapshot): void {
  workspaceStore.set(StoreStorageKey.IdeYunaWorkspaceStore, snapshot);
}

/** 读取当前工作区根（供 gitRpc 等兄弟服务复用同一存储实例，避免双实例写覆盖） */
export const readIdeWorkspaceRoot = (): string | null => readSnapshot().root;

/** 清空工作区存储（重置 IDE 数据目录用；符号索引缓存联动失效） */
export function clearIdeWorkspaceStore(): void {
  symbolIndexStore.clearAll();
  workspaceStore.delete(StoreStorageKey.IdeYunaWorkspaceStore);
}

/** RPC 请求动作 → 参数元组 */
export type IdeWorkspaceRpcReq = {
  action?: string;
  args?: unknown[];
};

/** RPC 响应（各 action 自有形状；readTextPreview 等历史契约无 ok 字段故可选） */
export type IdeWorkspaceRpcResp = {
  ok?: boolean;
  canceled?: boolean;
  error?: string;
  [key: string]: unknown;
};

type Props = LogicFuncProps<IdeWorkspaceRpcReq, IdeWorkspaceRpcResp>;

/** 读取动作入参（args 元组按位解构） */
function argAt(args: unknown[] | undefined, index: number): unknown {
  return Array.isArray(args) ? args[index] : undefined;
}

/** 将未知值收窄为字符串（非法回退空串） */
function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** 将未知值收窄为对象（非法回退空对象） */
function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/** 登记工作区根目录并写入最近列表（去重置顶；resolve 规范化防脏路径落库），返回规范化后的根 */
function updateRoot(rootRaw: string): string {
  const root = path.resolve(rootRaw);
  const snapshot = readSnapshot();
  snapshot.root = root;
  snapshot.recents = [root, ...snapshot.recents.filter((p) => p !== root)].slice(
    0,
    MAX_RECENTS,
  );
  writeSnapshot(snapshot);
  return root;
}

/** 递归收集工作区内相对路径（忽略重目录，超上限即止；目录路径带尾斜杠） */
const FILE_LIST_CACHE_TTL_MS = 5000;
let fileListCache: { root: string; paths: string[]; expires: number } | null = null;

/** 收集文件列表（带短 TTL 缓存：searchFiles 随 keystroke 高频触发，避免每次全量重扫） */
async function collectFiles(root: string): Promise<string[]> {
  const now = Date.now();
  if (fileListCache && fileListCache.root === root && now < fileListCache.expires) {
    return fileListCache.paths;
  }
  const out: string[] = [];
  const walk = async (relDir: string): Promise<void> => {
    if (out.length >= MAX_LIST_FILES) {
      return;
    }
    const absDir = relDir ? path.join(root, relDir) : root;
    let dirents;
    try {
      dirents = await fs.readdir(absDir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of dirents) {
      if (out.length >= MAX_LIST_FILES) {
        return;
      }
      const rel = relDir ? `${relDir}/${ent.name}` : ent.name;
      if (ent.isDirectory()) {
        if (IGNORED_DIR_NAMES.has(ent.name)) {
          continue;
        }
        out.push(`${rel}/`);
        await walk(rel);
      } else if (ent.isFile()) {
        out.push(rel);
      }
    }
  };
  await walk('');
  fileListCache = { root, paths: out, expires: now + FILE_LIST_CACHE_TTL_MS };
  return out;
}

/** 原生目录选择对话框（宿主窗口存在时挂为父窗口） */
async function pickDirectory(
  yunaWinId: string,
): Promise<{ ok: boolean; canceled?: boolean; path?: string }> {
  const parent = getYunaWindowById(yunaWinId) ?? undefined;
  const options = {
    properties: ['openDirectory'] as Array<'openDirectory'>,
    title: '选择工作区文件夹',
  };
  const result = parent
    ? await dialog.showOpenDialog(parent, options)
    : await dialog.showOpenDialog(options);
  if (result.canceled || result.filePaths.length === 0) {
    return { ok: false, canceled: true };
  }
  return { ok: true, path: result.filePaths[0] };
}

/** 拷贝本地图片到附件目录并返回虚拟 relPath（选图入会话用） */
async function copyIntoAttachments(absPath: string): Promise<string | null> {
  try {
    await fs.mkdir(getAttachmentDir(), { recursive: true });
    const safeName = path
      .basename(absPath)
      .replace(/[^\w.\u4e00-\u9fa5-]+/g, '_');
    const relPath = `${ATTACHMENT_RELPATH_PREFIX}${Date.now()}-${randomUUID().slice(0, 6)}-${safeName}`;
    await fs.copyFile(absPath, path.join(getAttachmentDir(), path.basename(relPath)));
    return relPath;
  } catch {
    return null;
  }
}

/** 外部编辑器工具 → CLI 命令候选（取首个 PATH 内可用的命令） */
const EDITOR_CLI_CANDIDATES: Record<string, string[]> = {
  vscode: ['code'],
  cursor: ['cursor'],
  antigravity: ['antigravity'],
};

/** 检测命令在 PATH 内是否可用（Windows 用 where，POSIX 用 which） */
function commandExists(command: string): Promise<boolean> {
  return new Promise((resolve) => {
    const checker = process.platform === 'win32' ? 'where' : 'which';
    const child = spawn(checker, [command], {
      windowsHide: true,
      shell: process.platform === 'win32',
    });
    child.on('close', (code) => resolve(code === 0));
    child.on('error', () => resolve(false));
  });
}

/** 以分离进程启动外部命令（Windows 下 .cmd 需经 shell 启动；含空格参数加引号） */
function spawnDetached(command: string, args: string[], cwd: string): void {
  const useShell = process.platform === 'win32';
  const safeArgs = useShell
    ? args.map((a) => (/[\s"]/.test(a) ? `"${a.replace(/"/g, '')}"` : a))
    : args;
  const child = spawn(command, safeArgs, {
    cwd,
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    shell: useShell,
  });
  child.unref();
}

/** 在外部终端打开工作区目录（Windows: wt→PowerShell 回退；macOS/Linux 按平台候选） */
async function launchExternalTerminal(root: string): Promise<boolean> {
  if (process.platform === 'win32') {
    if (await commandExists('wt')) {
      spawnDetached('wt', ['-d', root], root);
      return true;
    }
    spawnDetached(
      'powershell.exe',
      ['-NoExit', '-Command', `Set-Location -LiteralPath '${root.replace(/'/g, "''")}'`],
      root,
    );
    return true;
  }
  if (process.platform === 'darwin') {
    spawnDetached('open', ['-a', 'Terminal', root], root);
    return true;
  }
  const candidates: Array<{ command: string; args: string[] }> = [
    { command: 'x-terminal-emulator', args: ['--working-directory', root] },
    { command: 'gnome-terminal', args: [`--working-directory=${root}`] },
    { command: 'konsole', args: ['--workdir', root] },
    { command: 'xfce4-terminal', args: ['--working-directory', root] },
  ];
  for (const candidate of candidates) {
    if (await commandExists(candidate.command)) {
      spawnDetached(candidate.command, candidate.args, root);
      return true;
    }
  }
  return false;
}

/** 解析 SKILL.md frontmatter 中的 name/description 简单键值 */
function parseSkillFrontmatter(content: string): { name?: string; description?: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content);
  if (!match) {
    return {};
  }
  const out: { name?: string; description?: string } = {};
  for (const line of match[1].split(/\r?\n/)) {
    const m = /^(name|description):\s*(.*)$/.exec(line.trim());
    if (m) {
      out[m[1] as 'name' | 'description'] = m[2].trim().replace(/^["']|["']$/g, '');
    }
  }
  return out;
}

/** 扫描单个技能根目录（baseDirAbs = 技能根绝对路径；origin = 归属标记） */
async function scanSkillRoot(
  baseDirAbs: string,
  origin: 'project' | 'user',
): Promise<unknown[]> {
  const skills: unknown[] = [];
  let slugs: string[] = [];
  try {
    slugs = (await fs.readdir(baseDirAbs, { withFileTypes: true }))
      .filter((e) => e.isDirectory())
      .map((e) => e.name);
  } catch {
    return skills;
  }
  const relPrefix = origin === 'user' ? `${USER_DISK_SKILLS_DIR}` : DISK_SKILLS_DIR;
  for (const slug of slugs) {
    const skillMdRel = `${relPrefix}/${slug}/SKILL.md`;
    try {
      const content = await fs.readFile(path.join(baseDirAbs, slug, 'SKILL.md'), 'utf-8');
      const meta = parseSkillFrontmatter(content);
      skills.push({
        // info id 前缀与渲染层约定对齐：ws-skill-*（项目级）/ global-skill-*（用户级）
        id: `${origin === 'user' ? 'global-skill' : 'ws-skill'}-${slug}`,
        slug,
        name: meta.name ?? slug,
        description: meta.description ?? '',
        content,
        enabled: true,
        origin,
        skillSourceRelPath: skillMdRel,
        skillBaseDirAbs: path.join(baseDirAbs, slug),
      });
    } catch {
      continue;
    }
  }
  return skills;
}

/** 扫描工作区与用户级磁盘技能（.yuna/skills/<slug>/SKILL.md；可写根先做 auto 存量迁移；用户级同 slug 时项目级优先） */
async function listDiskSkills(root: string): Promise<unknown[]> {
  const projectSkillsRoot = path.join(root, DISK_SKILLS_DIR);
  const userSkillsRoot = path.join(os.homedir(), USER_DISK_SKILLS_DIR);
  // info 旧版 .yuna/skills/auto/<slug> 存量惰性迁移到单层（幂等，失败静默）
  await migrateLegacyAutoSkillDirs(projectSkillsRoot);
  await migrateLegacyAutoSkillDirs(userSkillsRoot);
  const [projectSkills, userSkills] = await Promise.all([
    scanSkillRoot(projectSkillsRoot, 'project'),
    scanSkillRoot(userSkillsRoot, 'user'),
  ]);
  // info 项目级优先：同 slug 去重（渲染层展示与 agent 注入均取项目实现）
  const seen = new Set(
    projectSkills.map((s) => (s as { slug: string }).slug),
  );
  const merged = [
    ...projectSkills,
    ...userSkills.filter((s) => !seen.has((s as { slug: string }).slug)),
  ];
  // info .claude/.cursor 生态技能只读兼容（同 slug .yuna 优先；user 级 compat 同 slug 让位于全部 .yuna 实现）
  const ownedSlugs = new Set(merged.map((s) => (s as { slug: string }).slug));
  const [projectCompat, userCompat] = await Promise.all([
    listDiskSkillsCompat(root, 'project'),
    listDiskSkillsCompat(os.homedir(), 'user'),
  ]);
  for (const compat of [...projectCompat, ...userCompat]) {
    if (ownedSlugs.has(compat.slug)) {
      continue;
    }
    ownedSlugs.add(compat.slug);
    merged.push({
      id: `${compat.origin === 'user' ? 'global-skill' : 'ws-skill'}-${compat.slug}`,
      slug: compat.slug,
      name: compat.name,
      description: compat.description,
      content: compat.content,
      enabled: true,
      origin: compat.origin,
      skillSourceRelPath: `${compat.sourceDir}/skills/${compat.slug}/SKILL.md`,
      skillBaseDirAbs: path.join(
        compat.origin === 'user' ? os.homedir() : root,
        compat.sourceDir,
        'skills',
        compat.slug,
      ),
    });
  }
  return merged;
}

/** 符号扫描参与的语言扩展（源码文本文件） */
const SYMBOL_FILE_EXTENSIONS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.py', '.go', '.rs',
  '.java', '.kt', '.swift', '.c', '.h', '.cpp', '.hpp', '.cs', '.php', '.rb',
]);
/** 符号扫描文件数上限 */
const MAX_SYMBOL_FILES = 400;
/** 符号命中上限（渲染端 quickOpen 展示条数） */
const MAX_SYMBOL_HITS = 60;

/**
 * 轻量文本符号搜索：持久索引 + mtime 失效增量重扫（无 LSP 依赖）。
 * 文件 mtime 未变的直接复用缓存符号；变化或缺失的文件才读盘重提。
 * 返回按「名称前缀命中优先 + 文件路径」排序的 top-K 命中。
 */
const symbolIndexStore = createSymbolIndexStore();
async function searchSymbolsInWorkspace(
  root: string,
  query: string,
  limit: number,
): Promise<Array<{ name: string; path: string; line: number; kind: string }>> {
  const all = await collectFiles(root);
  const files = all
    .filter((p) => {
      if (p.endsWith('/')) return false;
      const ext = path.extname(p).toLowerCase();
      return SYMBOL_FILE_EXTENSIONS.has(ext);
    })
    .slice(0, MAX_SYMBOL_FILES);
  // info 切根时清空旧索引，防跨工作区符号串扰
  const cached = symbolIndexStore.get(root);
  if (!cached) {
    symbolIndexStore.clear(root);
  }
  for (const rel of files) {
    const cachedEntry = cached?.get(rel);
    let absPath: string;
    try {
      absPath = path.join(root, rel);
      const stat = await fs.stat(absPath);
      // info mtime 未变则命中缓存，跳过读盘
      if (cachedEntry && cachedEntry.mtimeMs === stat.mtimeMs) {
        continue;
      }
      const content = await fs.readFile(absPath, 'utf-8');
      symbolIndexStore.set(root, rel, {
        mtimeMs: stat.mtimeMs,
        symbols: extractSymbolsFromContent(rel, content),
      });
    } catch {
      continue;
    }
  }
  // info 汇总索引内全部符号做内存匹配（文件被删除的条目自然不参与）
  const allSymbols: SymbolEntry[] = [];
  const fileMap = symbolIndexStore.get(root);
  if (fileMap) {
    const validFiles = new Set(files);
    for (const [rel, entry] of fileMap) {
      if (validFiles.has(rel)) {
        allSymbols.push(...entry.symbols);
      }
    }
  }
  return matchSymbolHits(allSymbols, query, limit);
}

/** /ide/workspace/rpc 入口：IDE 工作区目录挂载、文件树与磁盘读写 */
export default async function (props: Props): Promise<IdeWorkspaceRpcResp> {
  const body = (props?.requestBody?.body ?? {}) as Record<string, unknown>;
  const action = asString(body.action);
  const yunaWinId = asString(body.yunaWinId);
  const args = Array.isArray(body.args) ? body.args : [];
  const { root } = readSnapshot();

  switch (action) {
    // info 当前工作区根（无挂载时 root 为 null，渲染层展示欢迎引导）
    case 'workspace:get':
      return { ok: true, root };

    // info 原生目录选择并挂载
    case 'workspace:pickFolder': {
      const picked = await pickDirectory(yunaWinId);
      if (!picked.ok || !picked.path) {
        return { ok: false, canceled: picked.canceled === true };
      }
      const root = updateRoot(picked.path);
      return { ok: true, path: root };
    }

    // info 打开指定目录为工作区（最近列表项复选）
    case 'workspace:openPath': {
      const target = asString(argAt(args, 0));
      if (!target) {
        return { ok: false, error: 'invalid-open-path' };
      }
      try {
        const stat = await fs.stat(target);
        if (!stat.isDirectory()) {
          return { ok: false, error: 'not-a-directory' };
        }
      } catch {
        return { ok: false, error: 'path-not-found' };
      }
      const root = updateRoot(target);
      return { ok: true, path: root };
    }

    // info 关闭工作区（保留最近列表；联动清理该根的 git 上下文快照缓存）
    case 'workspace:closeFolder': {
      const snapshot = readSnapshot();
      if (snapshot.root) {
        clearGitContextCacheForRoot(snapshot.root);
      }
      snapshot.root = null;
      writeSnapshot(snapshot);
      return { ok: true };
    }

    // info 最近工作区列表（逐项存在性过滤：已删除/不可达目录不再返回并同步修剪持久化列表，
    // info 对齐 Async 逐项 fs.existsSync 语义）
    case 'workspace:listRecents': {
      const snapshot = readSnapshot();
      const checks = await Promise.all(
        snapshot.recents.map(async (p) => {
          try {
            return (await fs.stat(p)).isDirectory() ? p : null;
          } catch {
            return null;
          }
        }),
      );
      const paths = checks.filter((p): p is string => Boolean(p));
      if (paths.length !== snapshot.recents.length) {
        snapshot.recents = paths;
        writeSnapshot(snapshot);
      }
      return { ok: true, paths };
    }

    // info 移除最近列表项
    case 'workspace:removeRecent': {
      const target = asString(argAt(args, 0));
      const snapshot = readSnapshot();
      snapshot.recents = snapshot.recents.filter((p) => p !== target);
      writeSnapshot(snapshot);
      return { ok: true };
    }

    // info 全量相对路径列表（按需拉取；仅文件，目录项由文件树按需加载）
    case 'workspace:listFiles': {
      if (!root) {
        return { ok: false, error: 'no-workspace' };
      }
      const all = await collectFiles(root);
      const paths = all.filter((p) => !p.endsWith('/'));
      return { ok: true, paths };
    }

    // info 文件名子串搜索（top-K；仅文件；工作区未挂载返回空；git 变更文件提权置顶）
    case 'workspace:searchFiles': {
      const payload = asRecord(argAt(args, 0));
      const query = asString(payload.query).trim().toLowerCase();
      const limit = typeof payload.limit === 'number' ? payload.limit : 60;
      if (!root || !query) {
        return { ok: true, items: [] };
      }
      // info 读取渲染层透传的 git 变更路径（正斜杠相对路径），归一化为 Set 加速命中判断
      const gitSet = new Set(
        Array.isArray(payload.gitChangedPaths)
          ? payload.gitChangedPaths.filter((p): p is string => typeof p === 'string')
          : []
      );
      const all = await collectFiles(root);
      const matched = all.filter((p) => !p.endsWith('/') && p.toLowerCase().includes(query));
      // info 提权必须在截断前执行：git 命中文件按原相对顺序置前，其余文件跟后
      const promoted = gitSet.size
        ? [
            ...matched.filter((p) => gitSet.has(p)),
            ...matched.filter((p) => !gitSet.has(p)),
          ]
        : matched;
      const items = promoted.slice(0, limit).map((p) => ({
        path: p,
        label: p.split('/').pop() ?? p,
        description: p,
      }));
      return { ok: true, items };
    }

    // info 文件索引状态（v1 无索引进程，ready 即工作区已挂载）
    case 'workspaceFileIndex:status':
      return { ok: true, ready: !!root, root };

    // info 目录条目（文件树按需加载；目录优先按名排序）
    case 'fs:listDir': {
      const rel = asString(argAt(args, 0));
      if (!root) {
        return { ok: false, error: 'no-workspace' };
      }
      const abs = resolveInRoot(root, rel);
      if (!abs) {
        return { ok: false, error: 'path-outside-workspace' };
      }
      try {
        const dirents = await fs.readdir(abs, { withFileTypes: true });
        // info 忽略 node_modules/.git 等重目录名，防文件树全量渲染卡顿
        const filtered = dirents.filter((ent) => !IGNORED_DIR_NAMES.has(ent.name));
        const entries = filtered
          .map((ent) => ({
            name: ent.name,
            isDirectory: ent.isDirectory(),
            rel: rel ? `${rel}/${ent.name}` : ent.name,
          }))
          .sort((a, b) =>
            a.isDirectory === b.isDirectory
              ? a.name.localeCompare(b.name)
              : a.isDirectory
                ? -1
                : 1,
          );
        // info 单目录条目超限截断（先排序后截取；返回 truncated/total 供前端显示占位行，向后兼容）
        const cut = truncateWithTotal(entries, DIR_LIST_MAX_ENTRIES);
        return { ok: true, entries: cut.items, truncated: cut.truncated, total: cut.total };
      } catch {
        return { ok: false, error: 'readdir-failed' };
      }
    }

    // info 读取文本文件（编辑器主路径，越界拒绝）
    case 'fs:readFile': {
      const rel = asString(argAt(args, 0));
      if (!root) {
        return { ok: false, error: 'no-workspace' };
      }
      const abs = resolveInRoot(root, rel);
      if (!abs) {
        return { ok: false, error: 'path-outside-workspace' };
      }
      try {
        // info 大小上限（2MB）：编辑器场景拒绝全量读取，防超大文件拖垮渲染层
        const stat = await fs.stat(abs);
        if (stat.size > EDITOR_READ_MAX_BYTES) {
          return { ok: false, error: 'file-too-large' };
        }
        // info 二进制粗检（头部 8KB NUL 字节）：拒绝二进制文件进编辑器
        const buf = await fs.readFile(abs);
        if (isLikelyBinaryBuffer(buf)) {
          return { ok: false, error: 'binary-file' };
        }
        // info 编码嗅探（对齐 Async readTextFileSyncWithMetadata）：非 UTF-8 文件返回实际编码，
        // 渲染层写回时透传 encoding 即可按原编码落盘，避免 GBK/UTF-16 编辑重编码乱码
        const decoded = decodeTextBuffer(buf);
        return { ok: true, content: decoded.text, encoding: decoded.encoding };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }

    // info 文本预览（侧栏预览面板；对齐渲染端 SafeTextPreviewReadResult 契约，按 maxBytes 字节截断）
    case 'fs:readTextPreview': {
      const rel = asString(argAt(args, 0));
      const options = asRecord(argAt(args, 1));
      const maxBytes =
        typeof options.maxBytes === 'number' && options.maxBytes > 0
          ? options.maxBytes
          : MAX_PREVIEW_BYTES;
      if (!root) {
        return { ok: false, error: 'no-workspace' };
      }
      const abs = resolveInRoot(root, rel);
      if (!abs) {
        return { ok: false, error: 'path-outside-workspace' };
      }
      try {
        const buf = await fs.readFile(abs);
        const fileSize = buf.byteLength;
        // info 二进制粗检：头部 8KB 含 NUL 字节判定为不可预览文本（复用公共检测函数）
        if (isLikelyBinaryBuffer(buf)) {
          return { ok: true, canReadText: false, fileSize, previewKind: 'binary' };
        }
        const truncated = fileSize > maxBytes;
        return {
          ok: true,
          canReadText: true,
          content: (truncated ? buf.subarray(0, maxBytes) : buf).toString('utf-8'),
          fileSize,
          previewKind: truncated ? 'large' : 'text',
        };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }

    // info 写文件（新建/覆盖；父目录自动创建）
    case 'fs:writeFile': {
      const rel = asString(argAt(args, 0));
      const content = asString(argAt(args, 1));
      if (!root) {
        return { ok: false, error: 'no-workspace' };
      }
      const abs = resolveInRoot(root, rel);
      if (!abs) {
        return { ok: false, error: 'path-outside-workspace' };
      }
      try {
        await fs.mkdir(path.dirname(abs), { recursive: true });
        // info 写入编码（对齐 Async 写前嗅探保留原编码）：
        // 显式 encoding 参数优先（渲染层从读响应透传）；未传且覆盖已有文件时嗅探原编码回写，
        // 避免 GBK/UTF-16 文件被强制 utf-8 重编码；新建文件恒 utf-8
        let writeEncoding = asString(argAt(args, 2)).trim();
        if (!writeEncoding) {
          try {
            const existing = await fs.readFile(abs);
            writeEncoding = decodeTextBuffer(existing).encoding;
          } catch {
            writeEncoding = 'utf8';
          }
        }
        const outBuf =
          writeEncoding && writeEncoding.toLowerCase() !== 'utf-8' && writeEncoding.toLowerCase() !== 'utf8'
            ? encodeTextBuffer(content, writeEncoding)
            : Buffer.from(content, 'utf8');
        await fs.writeFile(abs, outBuf);
        // info 写盘后同步 LSP 文档快照（fire-and-forget；worker 未启动时懒启动）
        void lspService
          .syncDocument(root, rel, content)
          .catch((err) => console.warn('[ide-workspace] LSP 文档同步失败:', err instanceof Error ? err.message : err));
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }

    // info 重命名（同目录内；返回新相对路径供渲染层更新标签页）
    case 'fs:renameEntry': {
      const rel = asString(argAt(args, 0));
      const nextName = asString(argAt(args, 1)).trim();
      // info 新名必须是纯文件名：禁分隔符与相对目录段，防止改名移动位置
      if (
        !root ||
        !nextName ||
        nextName.includes('/') ||
        nextName.includes('\\') ||
        nextName === '.' ||
        nextName === '..'
      ) {
        return { ok: false, error: 'invalid-rename-payload' };
      }
      const abs = resolveInRoot(root, rel);
      if (!abs) {
        return { ok: false, error: 'path-outside-workspace' };
      }
      const parentDir = path.dirname(abs);
      const nextAbs = path.join(parentDir, nextName);
      if (!resolveInRoot(root, path.relative(root, nextAbs))) {
        return { ok: false, error: 'path-outside-workspace' };
      }
      // info 目标已存在显式拒绝（对齐 Async 'destination exists'）：直接 rename 会静默覆盖
      if (nodeFsExistsSync(nextAbs)) {
        return { ok: false, error: 'destination exists' };
      }
      try {
        await fs.rename(abs, nextAbs);
        const parentRel = path.dirname(rel);
        const newRel =
          parentRel === '.' ? nextName : `${parentRel}/${nextName}`;
        return { ok: true, newRel: newRel.replace(/\\/g, '/') };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }

    // info 删除（文件/目录递归；越界拒绝；目标不存在显式报错）
    case 'fs:removeEntry': {
      const rel = asString(argAt(args, 0));
      if (!root) {
        return { ok: false, error: 'no-workspace' };
      }
      const abs = resolveInRoot(root, rel);
      if (!abs) {
        return { ok: false, error: 'path-outside-workspace' };
      }
      // info 存在性检查（对齐 Async 'not found'）：force 删除对不存在路径假成功会掩盖状态
      if (!nodeFsExistsSync(abs)) {
        return { ok: false, error: 'not found' };
      }
      try {
        await fs.rm(abs, { recursive: true, force: true });
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }

    // info 原生选文件（工作区内返回相对路径）
    case 'fs:pickOpenFile': {
      if (!root) {
        return { ok: false, error: 'no-workspace' };
      }
      const parent = getYunaWindowById(yunaWinId) ?? undefined;
      const options = { properties: ['openFile'] as Array<'openFile'> };
      const result = parent
        ? await dialog.showOpenDialog(parent, options)
        : await dialog.showOpenDialog(options);
      if (result.canceled || result.filePaths.length === 0) {
        return { ok: false, canceled: true };
      }
      const picked = result.filePaths[0];
      const rel = path.relative(root, picked).replace(/\\/g, '/');
      // info 跨盘符时 path.relative 产生绝对路径，需一并拒绝
      if (rel.startsWith('..') || path.isAbsolute(rel)) {
        return { ok: false, error: 'path-outside-workspace' };
      }
      return { ok: true, relPath: rel };
    }

    // info 原生另存为（默认落工作区根，返回相对路径）
    case 'fs:pickSaveFile': {
      const payload = asRecord(argAt(args, 0));
      if (!root) {
        return { ok: false, error: 'no-workspace' };
      }
      const defaultName = asString(payload.defaultName) || 'Untitled.txt';
      const parent = getYunaWindowById(yunaWinId) ?? undefined;
      const options = { defaultPath: path.join(root, defaultName) };
      const result = parent
        ? await dialog.showSaveDialog(parent, options)
        : await dialog.showSaveDialog(options);
      if (result.canceled || !result.filePath) {
        return { ok: false, canceled: true };
      }
      const rel = path.relative(root, result.filePath).replace(/\\/g, '/');
      // info 跨盘符时 path.relative 产生绝对路径，需一并拒绝
      if (rel.startsWith('..') || path.isAbsolute(rel)) {
        return { ok: false, error: 'path-outside-workspace' };
      }
      return { ok: true, relPath: rel };
    }

    // info 选择本地图片入会话（多选；拷贝进附件目录返回虚拟 relPath）
    case 'workspace:pickComposerImages': {
      const parent = getYunaWindowById(yunaWinId) ?? undefined;
      const options = {
        properties: ['openFile', 'multiSelections'] as Array<
          'openFile' | 'multiSelections'
        >,
        filters: [
          { name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] },
        ],
      };
      const result = parent
        ? await dialog.showOpenDialog(parent, options)
        : await dialog.showOpenDialog(options);
      if (result.canceled || result.filePaths.length === 0) {
        return { ok: false, canceled: true };
      }
      const attachments: Array<{ relPath: string; imageMeta?: ComposerImageMetaDto }> = [];
      for (const absPath of result.filePaths) {
        const relPath = await copyIntoAttachments(absPath);
        if (!relPath) {
          continue;
        }
        // info 选图入会话：图片文件探测元数据附在返回项（非图片/解析失败不带该字段）
        const imageMeta = isImagePath(absPath)
          ? await probeImageMetaFromPath(absPath, relPath)
          : null;
        attachments.push(imageMeta ? { relPath, imageMeta } : { relPath });
      }
      if (attachments.length === 0) {
        return { ok: false, error: 'copy-attachment-failed' };
      }
      return { ok: true, attachments };
    }

    // info 工作区与用户级磁盘技能列表（.yuna/skills/<slug>/SKILL.md；origin 区分归属）
    case 'workspace:listDiskSkills': {
      if (!root) {
        return { ok: true, skills: [] };
      }
      return { ok: true, skills: await listDiskSkills(root) };
    }

    // info 删除磁盘技能（按 origin 分流：project 删工作区目录，user 删用户主目录；目录白名单防越界）
    case 'workspace:deleteSkillFromDisk': {
      const payload = asRecord(argAt(args, 0));
      // info 兼容旧调用：仅传 relPath 字符串视为项目级技能
      const legacyRel = argAt(args, 0);
      const origin =
        typeof payload.origin === 'string' && payload.origin === 'user' ? 'user' : 'project';
      const skillMdRel = asString(
        typeof payload.skillSourceRelPath === 'string' ? payload.skillSourceRelPath : legacyRel,
      ).replace(/\\/g, '/');
      const skillsRootAbs =
        origin === 'user'
          ? path.join(os.homedir(), USER_DISK_SKILLS_DIR)
          : root
            ? path.join(root, DISK_SKILLS_DIR)
            : null;
      if (
        !skillsRootAbs ||
        !skillMdRel.startsWith(
          `${origin === 'user' ? USER_DISK_SKILLS_DIR : DISK_SKILLS_DIR}/`,
        )
      ) {
        return { ok: false, error: 'invalid-skill-path' };
      }
      // info 二次防越界：解析后必须仍在技能根内
      const abs = path.resolve(skillsRootAbs, path.basename(path.dirname(skillMdRel)));
      if (!abs.startsWith(path.resolve(skillsRootAbs) + path.sep)) {
        return { ok: false, error: 'path-outside-skills-root' };
      }
      try {
        await fs.rm(abs, { recursive: true, force: true });
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }

    // info 外部工具打开工作区（编辑器 CLI/资源管理器/外部终端）
    case 'workspace:openInExternalTool': {
      const payload = asRecord(argAt(args, 0));
      const tool = asString(payload.tool);
      if (!root) {
        return { ok: false, code: 'no-workspace' };
      }
      const relPath = asString(payload.relPath).trim();
      let targetPath: string | undefined;
      if (relPath) {
        const abs = resolveInRoot(root, relPath.replace(/\\/g, '/'));
        if (!abs) {
          return { ok: false, code: 'outside-workspace', error: 'path is outside workspace' };
        }
        targetPath = abs;
      }
      const revealLine =
        typeof payload.revealLine === 'number' ? payload.revealLine : undefined;
      try {
        if (tool === 'explorer') {
          const err = await shell.openPath(targetPath ?? root);
          return err
            ? { ok: false, code: 'launch-failed', error: err }
            : { ok: true };
        }
        if (tool === 'terminal') {
          return (await launchExternalTerminal(root))
            ? { ok: true }
            : { ok: false, code: 'tool-unavailable' };
        }
        // info Trae 打开工作区：对齐平台 project 功能 openTraeOrder——优先已安装 exe，回退 PATH 内 trae CLI
        if (tool === 'trae') {
          const traeInfo = getSoftwareInfo('trae');
          if (traeInfo?.exePath && nodeFsExistsSync(traeInfo.exePath)) {
            spawnDetached(traeInfo.exePath, [targetPath ?? root], root);
            return { ok: true };
          }
          if (await commandExists('trae')) {
            const traeTarget = targetPath ?? root;
            const traeArg =
              targetPath && typeof revealLine === 'number' && revealLine > 0
                ? `${traeTarget}:${Math.floor(revealLine)}`
                : traeTarget;
            spawnDetached('trae', ['-n', traeArg], root);
            return { ok: true };
          }
          return { ok: false, code: 'tool-unavailable' };
        }
        const candidates = EDITOR_CLI_CANDIDATES[tool];
        if (!candidates) {
          return { ok: false, code: 'unsupported-tool', error: 'unsupported tool' };
        }
        let command: string | null = null;
        for (const candidate of candidates) {
          if (await commandExists(candidate)) {
            command = candidate;
            break;
          }
        }
        if (!command) {
          return { ok: false, code: 'tool-unavailable' };
        }
        const target = targetPath ?? root;
        const targetArg =
          targetPath && typeof revealLine === 'number' && revealLine > 0
            ? `${target}:${Math.floor(revealLine)}`
            : target;
        spawnDetached(command, ['-n', targetArg], root);
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          code: 'launch-failed',
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }

    // info 系统调用：默认程序打开（相对路径 → 沙箱解析；绝对路径直接使用，
    // info 支持 transcript 等应用自身数据文件（位于 workspace 之外；对齐原版 shellHandlers 语义））
    case 'shell:openDefault': {
      const rel = asString(argAt(args, 0)).replace(/\\/g, '/');
      if (!rel) {
        return { ok: false, error: 'empty-path' };
      }
      let abs = rel;
      if (!path.isAbsolute(abs)) {
        if (!root) {
          return { ok: false, error: 'no-workspace' };
        }
        const resolved = resolveInRoot(root, rel);
        if (!resolved) {
          return { ok: false, error: 'path-outside-workspace' };
        }
        abs = resolved;
      }
      const st = await fs.stat(abs).catch(() => null);
      if (!st || !st.isFile()) {
        return { ok: false, error: 'not-a-file' };
      }
      const err = await shell.openPath(abs);
      return err ? { ok: false, error: err } : { ok: true };
    }

    // info 系统调用：系统浏览器打开（shell.openExternal；仅 http/https 外链）
    case 'shell:openInBrowser': {
      if (!root) {
        return { ok: false, error: 'no-workspace' };
      }
      const rel = asString(argAt(args, 0)).replace(/\\/g, '/');
      const abs = resolveInRoot(root, rel);
      if (!abs) {
        return { ok: false, error: 'path-outside-workspace' };
      }
      // info 文件路径转 file:// URL 交给系统默认浏览器
      await shell.openExternal(`file:///${abs.replace(/\\/g, '/')}`);
      return { ok: true };
    }

    // info 系统调用：文件管理器中显示（shell.showItemInFolder）
    case 'shell:revealInFolder': {
      if (!root) {
        return { ok: false, error: 'no-workspace' };
      }
      const rel = asString(argAt(args, 0)).replace(/\\/g, '/');
      const abs = resolveInRoot(root, rel);
      if (!abs) {
        return { ok: false, error: 'path-outside-workspace' };
      }
      shell.showItemInFolder(abs);
      return { ok: true };
    }

    // info 系统调用：绝对路径在文件管理器中显示（调用方传绝对路径，校验存在性）
    case 'shell:revealAbsolutePath': {
      const abs = asString(argAt(args, 0));
      if (!abs) {
        return { ok: false, error: 'invalid-path' };
      }
      try {
        await fs.access(abs);
      } catch {
        return { ok: false, error: 'path-not-found' };
      }
      shell.showItemInFolder(abs);
      return { ok: true };
    }

    // info 工作区符号搜索（快速打开 @ 符号模式；轻量文本扫描，无 LSP 依赖）
    case 'workspace:searchSymbols': {
      const query = asString(argAt(args, 0)).trim();
      if (!root || !query) {
        return { ok: true, hits: [] };
      }
      // info 一期策略：LSP 符号（项目级 TS 分析）优先，不足回落正则行扫描（覆盖其余语言）
      let hits: Array<{ name: string; path: string; line: number; kind: string }> = [];
      try {
        const lspItems = await lspService.symbols(root, query, MAX_SYMBOL_HITS);
        hits = lspItems.map((it) => ({ name: it.name, path: it.path, line: it.line, kind: it.kind }));
      } catch (err) {
        console.warn('[ide-workspace] LSP 符号查询失败，回落正则扫描:', err instanceof Error ? err.message : err);
      }
      if (hits.length < MAX_SYMBOL_HITS) {
        const regexHits = await searchSymbolsInWorkspace(root, query, MAX_SYMBOL_HITS);
        const seen = new Set(hits.map((h) => `${h.path}:${h.name}`));
        for (const hit of regexHits) {
          if (hits.length >= MAX_SYMBOL_HITS) break;
          const key = `${hit.path}:${hit.name}`;
          if (!seen.has(key)) {
            hits.push(hit);
            seen.add(key);
          }
        }
      }
      return { ok: true, hits };
    }

    // info LSP 诊断查询（agent 工具与问题面板数据源）
    case 'workspace:lsp:diagnostics': {
      const relPath = asString(argAt(args, 0));
      if (!root || !relPath) {
        return { ok: false, error: 'invalid-lsp-payload' };
      }
      try {
        const diagnostics = await lspService.diagnostics(root, relPath);
        return { ok: true, diagnostics };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    }

    // info LSP 跳转定义
    case 'workspace:lsp:definition': {
      const relPath = asString(argAt(args, 0));
      const line = Number(argAt(args, 1)) || 1;
      const character = Number(argAt(args, 2)) || 1;
      if (!root || !relPath) {
        return { ok: false, error: 'invalid-lsp-payload' };
      }
      try {
        const locations = await lspService.definition(root, relPath, line, character);
        return { ok: true, locations };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    }

    // info LSP 悬停提示
    case 'workspace:lsp:hover': {
      const relPath = asString(argAt(args, 0));
      const line = Number(argAt(args, 1)) || 1;
      const character = Number(argAt(args, 2)) || 1;
      if (!root || !relPath) {
        return { ok: false, error: 'invalid-lsp-payload' };
      }
      try {
        const hover = await lspService.hover(root, relPath, line, character);
        return { ok: true, hover };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    }

    // info 会话记忆统计（memdir：主题文件数 + 入口索引行数）
    case 'workspace:memory:stats': {
      if (!root) {
        return { ok: false, error: 'no-workspace' };
      }
      const memoryDir = path.join(root, MEMORY_DIR);
      const entrypointPath = path.join(memoryDir, MEMORY_ENTRYPOINT_NAME);
      let entrypointExists = false;
      let entryCount = 0;
      try {
        const stat = await fs.stat(entrypointPath);
        if (stat.isFile()) {
          entrypointExists = true;
          const raw = await fs.readFile(entrypointPath, 'utf-8');
          entryCount = raw
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter(Boolean).length;
        }
      } catch {
        entrypointExists = false;
      }
      const topicFiles = (await scanMemoryTopicFiles(memoryDir)).length;
      return {
        ok: true,
        workspaceRoot: root,
        memoryDir,
        entrypointPath,
        entrypointExists,
        topicFiles,
        entryCount,
      };
    }

    // info 重建记忆入口索引（重扫主题文件并覆写 MEMORY.md）
    case 'workspace:memory:rebuild': {
      if (!root) {
        return { ok: false, error: 'no-workspace' };
      }
      const memoryDir = path.join(root, MEMORY_DIR);
      const entrypointPath = path.join(memoryDir, MEMORY_ENTRYPOINT_NAME);
      try {
        await fs.mkdir(memoryDir, { recursive: true });
        const headers = await scanMemoryTopicFiles(memoryDir);
        await fs.writeFile(entrypointPath, buildMemoryEntrypoint(headers), 'utf-8');
        return { ok: true, memoryDir, entrypointPath, topicFiles: headers.length };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }

    // info 应用路径（home/userData/temp，供渲染端初始化与默认目录）
    case 'app:getPaths':
      return {
        ok: true,
        home: app.getPath('home'),
        userData: app.getPath('userData'),
        temp: app.getPath('temp'),
      };

    // info 应用版本（关于面板与自动更新面板）
    case 'app:getVersion':
      return { ok: true, version: app.getVersion() };

    // info 原生标题栏着色（Windows titleBarOverlay；其余平台诚实降级）
    case 'theme:applyChrome': {
      const payload = (argAt(args, 0) ?? {}) as {
        backgroundColor?: string;
        symbolColor?: string;
      };
      const win = getYunaWindowById(yunaWinId);
      if (!win) {
        return { ok: false, error: 'window-not-found' };
      }
      try {
        win.setTitleBarOverlay({
          color: payload.backgroundColor,
          symbolColor: payload.symbolColor,
        });
        return { ok: true, applied: true };
      } catch (err) {
        // info 非 Windows 或窗口未启用 overlay 时抛错：如实返回，不假成功
        return {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }

    // info 用量统计数据目录选择（原生目录对话框；路径由渲染端经 settings:set 持久化）
    case 'usageStats:pickDirectory': {
      const picked = await pickDirectory(yunaWinId);
      if (!picked.ok || !picked.path) {
        return { ok: false, canceled: picked.canceled === true };
      }
      return { ok: true, path: picked.path };
    }

    default:
      return { ok: false, error: `unknown-ide-workspace-action: ${action}` };
  }
}
