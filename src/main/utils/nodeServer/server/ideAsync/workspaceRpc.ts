import { app, dialog, shell } from 'electron';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs/promises';
import { existsSync as nodeFsExistsSync, type Stats } from 'node:fs';
import { randomUUID } from 'node:crypto';
import type { LogicFuncProps } from '../../router';
import { clearGitContextCacheForRoot } from '../../../aiRuntime/ide/chat/gitContextBlock';
import { copyIntoYunaAttachments } from './yunaImageAttachmentCore';
import { copyFileChunked } from '../../../aiRuntime/ide/transfer/blobChunkTransfer';
import { pushWorkspaceTransferProgress } from '../../../aiRuntime/ide/transfer/transferProgressPush';
import {
  buildMemoryEntrypoint,
  MEMORY_DIR,
  MEMORY_ENTRYPOINT_NAME,
  scanMemoryTopicFiles,
} from '../../../aiRuntime/ide/memory/memdir';
import { migrateLegacyAutoSkillDirs } from '../../../aiRuntime/ide/chat/extractSkillsCore';
import { listDiskSkillsCompat } from '../../../aiRuntime/ide/chat/diskSkillsCompatCore';
import {
  readMarkdownFrontmatterMeta,
  stripMarkdownFrontmatter,
} from '../../../aiRuntime/ide/chat/markdownFrontmatterCore';
import {
  DISK_COMMAND_DIRS,
  mergeDiscoveredCommands,
  scanCommandDirectories,
} from '../../../aiRuntime/ide/chat/commandDiscoveryCore';
import {
  getYunaWindowById,
  getYunaWindowSurfaceById,
  focusYunaWindowById,
  createAsyncEditorWindow,
  resolveYunaWindowHostId,
  broadcastToYunaWindows,
} from '../../../routerWin/ide/yunaAppWindow';
import { getSoftwareInfo } from '../../utils/getAppToolPath';
import {
  EDITOR_CLI_CANDIDATES,
  commandExists,
  launchExternalTerminal,
  spawnDetached,
} from './externalToolLaunchCore';
import { runGenericLspAction, getGenericLspService } from './lspRpcCore';
import {
  toLegacyDiagnostics,
  toLegacyDocumentSymbols,
  toLegacyHover,
  toLegacyLocations,
} from './workspaceLspStackB';
import { getIdeToolWorkerClient } from '../../../ai/tools/ide/IdeToolWorkerClient';
import type { GenericLspPayload } from './lspRpcCore';
import { getLspStatus, removeLspServer, setLanguageSupportEnabled, setLspServerEnabled, setWorkspaceBridge, startLspInstall } from './lspControlCore';
import { LSP_SERVER_REGISTRY } from '../../../aiRuntime/ide/lsp/lspServerRegistry';
import type { LspServerId } from '../../../aiRuntime/ide/lsp/lspServerTypes';
import { EXTERNAL_ROOT_KEY, resolveExternalAbsPath, resolveInRoot } from './workspacePath';
import { issueMediaToken, mediaMimeForPath } from './mediaAccessCore';
import { readIdeSettingsFromDisk, readWorkspaceSettingsFromDisk } from './settingsRpc';
import { getIdeYunaSettingsStore } from '../../../aiRuntime/ide/chat/ideYunaSettingsStore';
import {
  ensureYunaAiWorkspaces,
  resolveYunaAiFeatureRoot,
  yunaAiRootPath,
} from './yunaFeatureWorkspaces';
import { StoreStorageKey } from '../../../../consts';
import {
  readWorkspaceSnapshotV2,
  writeWorkspaceSnapshotV2,
  clearWorkspaceSnapshotStore,
  buildCurrentFolders,
  folderIdentityOf,
  workspaceFileIdentityOf,
  readRefsForIdentity,
  readRefsForIdentityWithFile,
  mainRootOfIdentity,
  readIdeWorkspaceIdentity,
  isUntitledConfigPath,
} from './workspaceSnapshot';
import { writeWorkspaceRefsFile } from './workspaceRefsFile';
import {
  registerWindowRoot,
  unregisterWindowRoot,
  readIdeRootForWindow,
  readIdeIdentityForWindow,
  readWindowRootEntry,
  readWindowRootEntryForCaller,
  recordRecentPath,
  buildFoldersForWindowEntry,
  resolveWorkspaceOpenTarget,
  resolveFileOpenTarget,
  hasOtherWindowHoldingIdentity,
} from './workspaceWindowRoots';
import {
  MAIN_ROOT_KEY,
  buildFolder,
  isNestedPath,
  normRootKey,
  type YunaFolder,
} from '../../types/ide/workspaceFolders';
import {
  decodeTextBuffer,
  encodeTextBuffer,
} from '../../../aiRuntime/core/textEncoding';
import {
  parseWorkspaceFileContent,
  serializeUntitledFolders,
  serializeWorkspaceFoldersForSave,
  WORKSPACE_FILE_EXT,
  type ParsedWorkspaceFile,
} from './workspaceFileCore';
import {
  DIR_LIST_MAX_ENTRIES,
  EDITOR_READ_MAX_BYTES,
  EXPLORER_EXCLUDED_NAMES,
  IGNORED_DIR_NAMES,
  isLikelyBinaryBuffer,
  reorderReferencePaths,
  truncateWithTotal,
  validateEntryName,
} from './workspaceGuardCore';
import { collectIgnoredNames } from './explorerIgnored';
import { isUncNetworkPath } from './clipboardFilePathsCore';
import {
  copyEntryWithAtomicReplace,
  isSameResolvedPath,
  parseOverwriteNames,
} from './workspaceImportGuards';
import { syncWorkspaceWatchers } from './workspaceFsWatcher';
import { getWorkspaceFileIndex } from '../../../aiRuntime/ide/chat/workspaceFileIndexSingleton';
import {
  createSymbolIndexStore,
  extractSymbolsFromContent,
  matchSymbolHits,
  type SymbolEntry,
} from '../../../aiRuntime/ide/chat/symbolIndexCore';
import {
  searchScoredFiles,
  highlightSubstringMatches,
  type HighlightRange,
  type ScoredFileItem,
} from './fuzzyFileSearchCore';
import {
  isImagePath,
  probeImageMetaFromPath,
  type ComposerImageMetaDto,
} from './imageMetaUtil';
import { isPathExcludedByGlobs } from '../../../../../shared/ide/explorerGlob';
import {
  incrementalEntryName,
  type IncrementalNamingMode,
} from '../../../../../shared/ide/incrementalNaming';

/** 递归列文件上限（防止超大仓库拖垮主进程） */
const MAX_LIST_FILES = 5000;
/** 快速打开文件搜索拉取上限（宽松上限：内存评分 5 万条路径仍可在数十 ms 内完成） */
const MAX_SEARCH_FILES = 50000;
/** 文本预览默认字节上限（消费端可通过 args.maxBytes 覆盖） */
const MAX_PREVIEW_BYTES = 1_500_000;

/** 空忽略名集合（fs:listDir 关闭 ignored 标记时复用，避免逐次分配） */
const EMPTY_NAME_SET: ReadonlySet<string> = new Set();

/** 大文件分片复制阈值（字节）：超过后走断点续传 + 摘要校验 + 进度广播 */
const LARGE_FILE_CHUNK_THRESHOLD = 4 * 1024 * 1024;

/** 最近工作区列表上限：读 workspace 设置域 recentsLimit（clamp 10..500，缺省 20，settings 分层唯一权威来源） */
const recentsLimit = (): number => readWorkspaceSettingsFromDisk().recentsLimit;

/**
 * 参考清单文件同步：folder 目录身份时把 refs 落盘到主项目内 .yuna/references.json（跨实例共享）；
 * untitled/file 身份另有载体文件回写机制，此处不接管。尽力而为：写失败静默（store 仍为回退权威）。
 */
async function syncWorkspaceRefsFile(identity: string, refs: string[]): Promise<void> {
  const mainRoot = mainRootOfIdentity(identity);
  if (!mainRoot) {
    return;
  }
  await writeWorkspaceRefsFile(mainRoot, refs);
}

/** 工作区磁盘技能固定目录（相对工作区根） */
const DISK_SKILLS_DIR = '.yuna/skills';

/** 用户级磁盘技能固定目录（相对用户主目录；与 agent 落盘引导路径一致） */
const USER_DISK_SKILLS_DIR = '.yuna/skills';

/** 提示词模板固定目录（相对工作区根/用户主目录） */
const PROMPTS_DIR = '.yuna/prompts';

/** 提示词模板正文大小上限（防超大文件拖垮菜单装载） */
const PROMPT_TEMPLATE_MAX_CHARS = 32_000;

/** 提示词模板条目（渲染层 slash 菜单数据源；name 取 frontmatter 或文件名） */
type PromptTemplateEntry = {
  /** 模板名（文件名去 .md，小写归一） */
  name: string;
  /** 展示名（frontmatter name 或文件名） */
  displayName: string;
  /** 描述（frontmatter description，可空） */
  description: string;
  /** 模板正文（frontmatter 剥离 + 截断） */
  body: string;
  /** 归属：project=工作区 / user=用户主目录 */
  origin: 'project' | 'user';
};

/** 解析 md frontmatter 中的 name/description（统一 YAML 口径） */
function parsePromptFrontmatter(content: string): { name?: string; description?: string } {
  return readMarkdownFrontmatterMeta(content);
}

/** 剥离 markdown frontmatter 段（--- 包围） */
function stripPromptFrontmatter(content: string): string {
  return stripMarkdownFrontmatter(content);
}

/** 扫描单个提示词模板目录（*.md 一级文件；目录缺失/读失败静默跳过） */
async function scanPromptRoot(promptsRootAbs: string, origin: 'project' | 'user'): Promise<PromptTemplateEntry[]> {
  const out: PromptTemplateEntry[] = [];
  let entries: import('fs').Dirent[];
  try {
    entries = await fs.readdir(promptsRootAbs, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const ent of entries) {
    if (!ent.isFile() || !/\.md$/i.test(ent.name)) {
      continue;
    }
    try {
      const raw = await fs.readFile(path.join(promptsRootAbs, ent.name), 'utf-8');
      const meta = parsePromptFrontmatter(raw);
      const baseName = ent.name.replace(/\.md$/i, '');
      const body = stripPromptFrontmatter(raw).trim();
      if (!body) {
        continue;
      }
      out.push({
        name: baseName.toLowerCase(),
        displayName: meta.name || baseName,
        description: meta.description ?? '',
        body: body.slice(0, PROMPT_TEMPLATE_MAX_CHARS),
        origin,
      });
    } catch {
      continue;
    }
  }
  return out;
}

/** 扫描工作区与用户级提示词模板（.yuna/prompts/*.md；同名时项目级优先） */
async function listPromptTemplates(root: string | null): Promise<PromptTemplateEntry[]> {
  const [projectPrompts, userPrompts] = await Promise.all([
    root ? scanPromptRoot(path.join(root, PROMPTS_DIR), 'project') : Promise.resolve([]),
    scanPromptRoot(path.join(os.homedir(), PROMPTS_DIR), 'user'),
  ]);
  const seen = new Set(projectPrompts.map((p) => p.name));
  return [...projectPrompts, ...userPrompts.filter((p) => !seen.has(p.name))];
}

/** 磁盘命令条目（渲染层 slash 菜单数据源；与 agent 预处理 AgentPrepCommand 同形状） */
type DiskCommandEntry = {
  name: string;
  slash: string;
  body: string;
  invocation?: 'template' | 'prompt';
  description?: string;
};

/** 磁盘命令扫描依赖（fs 适配为最小只读形状） */
const commandScanDeps = {
  readdir: async (dirAbs: string): Promise<Array<{ name: string; isFile: boolean }>> => {
    const entries = await fs.readdir(dirAbs, { withFileTypes: true });
    return entries.map((ent) => ({ name: ent.name, isFile: ent.isFile() }));
  },
  readFile: (fileAbs: string): Promise<string> => fs.readFile(fileAbs, 'utf-8'),
};

/** 扫描工作区与用户级磁盘命令（.yuna / .claude / .opencode 的 commands 目录；同名时项目级优先） */
async function listDiskCommands(root: string | null): Promise<DiskCommandEntry[]> {
  const [projectCommands, userCommands] = await Promise.all([
    scanCommandDirectories({
      dirsAbs: root ? DISK_COMMAND_DIRS.map((dir) => path.join(root, dir)) : [],
      deps: commandScanDeps,
    }),
    scanCommandDirectories({
      dirsAbs: DISK_COMMAND_DIRS.map((dir) => path.join(os.homedir(), dir)),
      deps: commandScanDeps,
    }),
  ]);
  return mergeDiscoveredCommands({ project: projectCommands, user: userCommands, takenSlash: new Set() });
}

/** 读取快照（V2 语义：含 refsByProject 与 untitledConfigPath，V1 脏数据自动兜底） */
const readSnapshot = readWorkspaceSnapshotV2;

/** 写入快照（canonical 化见 workspaceSnapshot） */
const writeSnapshot = writeWorkspaceSnapshotV2;

/** 读取当前工作区根与身份键（re-export 供 chatRpc 等兄弟服务兼容；新代码直接从 workspaceSnapshot 导入） */
export {
  readIdeWorkspaceRoot,
  readIdeWorkspaceIdentity,
} from './workspaceSnapshot';

/** 按调用窗口读取工作区根（re-export 供插件等无窗口句柄的服务按窗口解析项目根） */
export { readIdeRootForWindow } from './workspaceWindowRoots';

/** 清空工作区存储（重置 IDE 数据目录用；符号索引缓存联动失效） */
export function clearIdeWorkspaceStore(): void {
  symbolIndexStore.clearAll();
  clearWorkspaceSnapshotStore();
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

/** 从通道 options 对象读取可选 rootKey（缺省/空值一律视为主项目，保证旧调用零改动） */
function rootKeyFromOptions(options: unknown): string {
  const rec = asRecord(options);
  return typeof rec.rootKey === 'string' && rec.rootKey ? rec.rootKey : MAIN_ROOT_KEY;
}

/**
 * 写类通道从 args 元组提取 options（防参数错位绕过门禁）：
 * 约定 options 是最后一个对象参数（末位优先），其余为位置参数。
 * 旧调用（无 options）返回 undefined → 视为主项目，零改动兼容。
 */
function writeOptionsFromArgs(args: unknown[]): unknown {
  for (let i = args.length - 1; i >= 0; i -= 1) {
    const candidate = args[i];
    if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

/** 按键定位 folder；未命中返回 null */
function folderByKey(folders: YunaFolder[], rootKey: string): YunaFolder | null {
  return folders.find((f) => f.rootKey === rootKey) ?? null;
}

/** 读取「允许编辑参考项目」设置（agent.referencesEditable，缺省开启；磁盘直读防跨 chunk 实例缓存失联） */
function isReferencesEditable(): boolean {
  const stored = readIdeSettingsFromDisk();
  const agent = stored?.agent;
  if (!agent || typeof agent !== 'object' || Array.isArray(agent)) {
    return true;
  }
  return (agent as Record<string, unknown>).referencesEditable !== false;
}

/** 参考项目写门禁：主项目放行；参考项目按设置放行，默认拒绝（对 agent 语义无开关） */
function assertFolderWritable(folder: YunaFolder): string | null {
  if (folder.kind === 'main') {
    return null;
  }
  return isReferencesEditable() ? null : 'path-readonly';
}

/** 通道目标解析结果：命中 folder + 沙箱内绝对路径 */
type ChannelTarget = { folder: YunaFolder; abs: string };

/** 解析通道目标：按 rootKey 定位 folder 并将相对路径解析到其根内；folder 不存在或越界返回 null */
function resolveChannelTarget(
  folders: YunaFolder[],
  rootKey: string,
  rel: string,
): ChannelTarget | null {
  const folder = folderByKey(folders, rootKey);
  if (!folder) {
    return null;
  }
  const abs = resolveInRoot(folder.absPath, rel);
  if (!abs) {
    return null;
  }
  return { folder, abs };
}

/** LSP 查询根解析结果：归属键 + 该根绝对路径 */
type LspQueryRoot = { rootKey: string; absPath: string };

/**
 * 解析 LSP 查询目标根：rootKey 命中 folder 时用该 folder（参考项目跳转/hover 场景），
 * 否则回落当前窗口主根。均不可用返回 null。
 */
function resolveLspQueryRoot(
  folders: YunaFolder[],
  root: string | null,
  rootKey: string,
): LspQueryRoot | null {
  if (rootKey && rootKey !== MAIN_ROOT_KEY) {
    const folder = folderByKey(folders, rootKey);
    return folder ? { rootKey: folder.rootKey, absPath: folder.absPath } : null;
  }
  return root ? { rootKey: MAIN_ROOT_KEY, absPath: root } : null;
}

/** 登记工作区根目录并写入最近列表（去重置顶；resolve 规范化防脏路径落库），返回规范化后的根 */
function updateRoot(rootRaw: string): string {
  const root = path.resolve(rootRaw);
  const snapshot = readSnapshot();
  snapshot.root = root;
  // info 挂载目录即 folder 身份（原工作区身份随切走而弃）：
  // info untitled 临时标记一并清除（切走即弃），否则残留标记会让后续 addReference 误判 untitled 态
  const carriedConfigPath = snapshot.untitledConfigPath;
  snapshot.untitledConfigPath = null;
  snapshot.identity = folderIdentityOf(root);
  const keptRecents = snapshot.recents.filter((p) => p !== root && p !== carriedConfigPath);
  // info 被切走的 untitled 组合工作区补入最近列表：其无其他 UI 入口，不保留则其下历史会话只能靠手选文件找回
  snapshot.recents = [root, ...(carriedConfigPath ? [carriedConfigPath] : []), ...keptRecents].slice(
    0,
    recentsLimit(),
  );
  writeSnapshot(snapshot);
  return root;
}

/** 由 file:/untitled: 身份键反推工作区文件路径（无前缀或非 .yuna-workspace 返回 null） */
function workspaceFilePathOfIdentity(identity: string | null): string | null {
  if (!identity) {
    return null;
  }
  if (!identity.startsWith('file:') && !identity.startsWith('untitled:')) {
    return null;
  }
  const p = identity.slice(identity.indexOf(':') + 1);
  return p.toLowerCase().endsWith(WORKSPACE_FILE_EXT) ? p : null;
}

/**
 * info 载体回写前置校验：读取并解析载体文件；仅在「主项目与当前根一致」且「文件参考列表与操作前
 * info 快照记忆逐一相同（同集合同数量）」时返回解析产物，否则返回 null 放弃原地回写。
 * info 放弃场景：用户手工增删 folder（文件与记忆分叉）、读取或解析失败、主项目不符。
 */
async function readRewritableCarrier(
  carrierPath: string,
  mainRoot: string,
  expectedRefs: string[],
): Promise<Extract<ParsedWorkspaceFile, { ok: true }> | null> {
  try {
    const raw = await fs.readFile(carrierPath, 'utf-8');
    const parsed = parseWorkspaceFileContent(raw, carrierPath);
    if (!parsed.ok || normRootKey(parsed.mainRoot) !== normRootKey(mainRoot)) {
      return null;
    }
    const fileKeys = parsed.refPaths.map((p) => normRootKey(p)).sort();
    const snapKeys = expectedRefs.map((p) => normRootKey(p)).sort();
    const same =
      fileKeys.length === snapKeys.length && fileKeys.every((k, i) => k === snapKeys[i]);
    return same ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * 定位当前挂载工作区的记忆载体文件：窗口以 .yuna-workspace 文件挂载时取窗口条目路径；
 * 未注册窗口按当前身份反推（untitled 临时文件优先，其次已保存的 file 身份工作区文件）。
 * 目录态（无文件载体）返回 null。
 */
function resolveWorkspaceCarrierPath(params: {
  /** 窗口已注册时的挂载文件路径（目录态为 null） */
  windowConfigPath: string | null | undefined;
  /** 调用窗口是否已注册（注册即窗口级隔离语义） */
  windowRegistered: boolean;
  /** 全局 untitled 临时文件路径（未注册窗口使用） */
  globalUntitledPath: string | null;
  yunaWinId: string;
}): string | null {
  const { windowConfigPath, windowRegistered, globalUntitledPath, yunaWinId } = params;
  if (windowRegistered) {
    return windowConfigPath ?? null;
  }
  if (globalUntitledPath && isUntitledConfigPath(globalUntitledPath)) {
    return globalUntitledPath;
  }
  return workspaceFilePathOfIdentity(readIdeIdentityForWindow(yunaWinId));
}

/**
 * info 记忆载体回写：把操作后的参考项目列表写回载体文件，使文件内容与内存记忆保持一致；
 * info 不回写则重开/冷启动按旧文件内容恢复，被移除的参考项目会复活。保留文件中已有的条目自定义名。
 */
async function rewriteWorkspaceCarrier(params: {
  carrierPath: string;
  parsed: Extract<ParsedWorkspaceFile, { ok: true }>;
  mainRoot: string;
  refPaths: string[];
}): Promise<void> {
  const { carrierPath, parsed, mainRoot, refPaths } = params;
  // info 保名映射：按绝对路径归一后取文件中已有的自定义名（缺省回落目录名）
  const nameByKey = new Map<string, string>();
  if (parsed.mainName) {
    nameByKey.set(normRootKey(parsed.mainRoot), parsed.mainName);
  }
  for (const entry of parsed.refEntries) {
    if (entry.name) {
      nameByKey.set(normRootKey(entry.absPath), entry.name);
    }
  }
  await fs
    .writeFile(
      carrierPath,
      // info untitled 临时文件保持绝对路径形态（与升级/创建链路一致）；已保存文件写相对路径形态
      isUntitledConfigPath(carrierPath)
        ? serializeUntitledFolders([mainRoot, ...refPaths])
        : serializeWorkspaceFoldersForSave({
            mainRoot,
            refPaths,
            targetDir: path.dirname(carrierPath),
            nameOf: (abs) => nameByKey.get(normRootKey(abs)),
          }),
      'utf-8',
    )
    // info 回写失败不回滚内存态（列表已即时收敛）；文件为准，下次打开可能复活该项
    .catch(() => undefined);
}

/** untitled 组合工作区临时目录（userData/workspaces） */
const untitledWorkspacesDir = (): string => path.join(app.getPath('userData'), 'workspaces');

/** 身份迁移 sink 类型：fromIdentity 身份下的归属数据迁移到 toIdentity（threads 等按身份索引的数据） */
type IdentityMigrationSink = (fromIdentity: string, toIdentity: string) => void;
const identityMigrationSinks: IdentityMigrationSink[] = [];

/** 注册身份迁移 sink（chatRpc 等身份数据持有方在模块初始化时注册；避免反向依赖成环） */
export function registerIdentityMigrationSink(sink: IdentityMigrationSink): void {
  identityMigrationSinks.push(sink);
}

/** 触发全部已注册 sink（无注册时静默跳过——测试环境/未加载 chat 模块的场景） */
function runIdentityMigrationSinks(fromIdentity: string, toIdentity: string): void {
  for (const sink of identityMigrationSinks) {
    sink(fromIdentity, toIdentity);
  }
}

/** 将 folder 列表登记为当前工作区（写 root + refs 记忆 + recents 去重置顶），folders[0]=主项目 */
function applyFoldersToSnapshot(mainRoot: string, refPaths: string[], identity?: string): string {
  const root = path.resolve(mainRoot);
  const snapshot = readSnapshot();
  // info refs 记忆按身份键落位（folder/file/untitled 态天然隔离；显式 identity 缺省为 folder 键）
  const identityKey = identity ?? folderIdentityOf(root);
  snapshot.root = root;
  snapshot.identity = identityKey;
  snapshot.refsByProject = {
    ...snapshot.refsByProject,
    [identityKey]: refPaths.map((p) => path.resolve(p)),
  };
  snapshot.recents = [root, ...snapshot.recents.filter((p) => p !== root)].slice(
    0,
    recentsLimit(),
  );
  writeSnapshot(snapshot);
  return root;
}

/** .yuna-workspace 文件 folder 条目（解析产物：绝对路径 + 可选自定义名） */
type WorkspaceFileFolderEntry = { absPath: string; name?: string };

/**
 * .yuna-workspace 文件 folder 组装通路（与 applyFoldersToSnapshot 落库等价）：
 * refs 按身份键存绝对路径（name 不入库，仅响应层展示），并返回带 name 的 folder 列表供渲染层立即展示。
 */
function applyWorkspaceFileFolders(
  mainRoot: string,
  mainName: string | undefined,
  refs: WorkspaceFileFolderEntry[],
  identity: string,
): YunaFolder[] {
  const root = path.resolve(mainRoot);
  const snapshot = readSnapshot();
  snapshot.root = root;
  snapshot.identity = identity;
  snapshot.refsByProject = {
    ...snapshot.refsByProject,
    [identity]: refs.map((r) => path.resolve(r.absPath)),
  };
  snapshot.recents = [root, ...snapshot.recents.filter((p) => p !== root)].slice(
    0,
    recentsLimit(),
  );
  writeSnapshot(snapshot);
  // info 响应层组装：主项目在前，自定义 name 覆盖 basename 缺省（buildFolder 对空串自动回落 basename）
  return [
    buildFolder('main', root, mainName),
    ...refs.map((r) => buildFolder('reference', r.absPath, r.name)),
  ];
}

/** 递归收集工作区内相对路径（忽略重目录，超上限即止；目录路径带尾斜杠） */
const FILE_LIST_CACHE_TTL_MS = 5000;
let fileListCache: {
  root: string;
  paths: string[];
  expires: number;
  /** 列表上限（上限变化时缓存失效重建） */
  maxFiles: number;
} | null = null;

/** 收集文件列表（带短 TTL 缓存：searchFiles 随 keystroke 高频触发，避免每次全量重扫） */
async function collectFiles(root: string, maxFiles = MAX_LIST_FILES): Promise<string[]> {
  const now = Date.now();
  if (
    fileListCache &&
    fileListCache.root === root &&
    fileListCache.maxFiles === maxFiles &&
    now < fileListCache.expires
  ) {
    return fileListCache.paths;
  }
  const out: string[] = [];
  const walk = async (relDir: string): Promise<void> => {
    if (out.length >= maxFiles) {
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
      if (out.length >= maxFiles) {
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
  fileListCache = { root, paths: out, expires: now + FILE_LIST_CACHE_TTL_MS, maxFiles };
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

/** 读取诊断设置（settings.diagnostics.prefixDump；与 ideChatService 读法同语义，避免反向依赖） */
function readIdePrefixDumpSettingForRpc(): { enabled: boolean; dir: string } {
  const snapshot = getIdeYunaSettingsStore().get(
    StoreStorageKey.IdeYunaSettingsStore,
  ) as {
    diagnostics?: { prefixDumpEnabled?: unknown; prefixDumpDir?: unknown };
  } | undefined;
  const diag = snapshot?.diagnostics;
  return {
    enabled: diag?.prefixDumpEnabled === true,
    dir: typeof diag?.prefixDumpDir === 'string' ? diag.prefixDumpDir : '',
  };
}

/** 递归统计目录内文件数与字节量（诊断面板展示用；失败按 0 计） */
async function collectPrefixDumpStats(dir: string): Promise<{ files: number; bytes: number; threads: number }> {
  let files = 0;
  let bytes = 0;
  const threadDirs = new Set<string>();
  const walk = async (current: string, isRoot: boolean): Promise<void> => {
    let entries: import('node:fs').Dirent[];
    try {
      entries = await fs.readdir(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (!isRoot) threadDirs.add(full);
        await walk(full, false);
      } else {
        files += 1;
        try {
          bytes += (await fs.stat(full)).size;
        } catch {
          /* ignore */
        }
      }
    }
  };
  await walk(dir, true);
  return { files, bytes, threads: threadDirs.size };
}

/** 清空诊断目录内容（保留目录本身；返回删除的条目数） */
async function clearPrefixDumpDir(dir: string): Promise<number> {
  let entries: import('node:fs').Dirent[];
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  let removed = 0;
  for (const entry of entries) {
    try {
      await fs.rm(path.join(dir, entry.name), { recursive: true, force: true });
      removed += 1;
    } catch {
      /* ignore */
    }
  }
  return removed;
}

/** 拷贝本地图片到 yuna 附件目录并返回虚拟 relPath（选图入会话用；独立于 aiRuntime 附件体系） */
async function copyIntoAttachments(absPath: string): Promise<string | null> {
  return copyIntoYunaAttachments(absPath);
}

/** 导入重名增量命名探测上限（防止极端目录下无限探测） */
const IMPORT_NAME_ATTEMPT_LIMIT = 500;

/**
 * 规整导入重名命名策略：非法取值或缺省一律回落 simple（与渲染层粘贴策略默认一致）。
 * @param value 渲染层透传的策略值
 */
function importNamingModeOf(value: unknown): IncrementalNamingMode {
  return value === 'smart' || value === 'disabled' ? value : 'simple';
}

/**
 * 在目标目录内解析可用条目名：原名空闲直接用原名，否则按策略递增探测。
 * @returns 可用名；禁用策略冲突或探测上限用尽返回 null（由调用方按跳过项上报，不静默改名）
 */
function resolveAvailableEntryName(
  dirAbs: string,
  name: string,
  mode: IncrementalNamingMode,
): string | null {
  if (!nodeFsExistsSync(path.join(dirAbs, name))) {
    return name;
  }
  if (mode === 'disabled') {
    return null;
  }
  for (let ordinal = 1; ordinal <= IMPORT_NAME_ATTEMPT_LIMIT; ordinal += 1) {
    const candidate = incrementalEntryName(name, ordinal, mode);
    if (!nodeFsExistsSync(path.join(dirAbs, candidate))) {
      return candidate;
    }
  }
  return null;
}

/** 外部工具启动核心（编辑器 CLI 候选/命令检测/分离进程启动/外部终端）已抽离 externalToolLaunchCore */

/** 解析 SKILL.md frontmatter 中的 name/description（统一 YAML 口径） */
function parseSkillFrontmatter(content: string): { name?: string; description?: string } {
  return readMarkdownFrontmatterMeta(content);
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
        // info id 前缀与渲染层约定一致：ws-skill-*（项目级）/ global-skill-*（用户级）
        id: `${origin === 'user' ? 'global-skill' : 'ws-skill'}-${slug}`,
        slug,
        name: meta.name ?? slug,
        description: meta.description ?? '',
        content: stripMarkdownFrontmatter(content),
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
      skillSourceRelPath: `${compat.sourceDir}/${compat.skillsSubDir}/${compat.slug}/SKILL.md`,
      skillBaseDirAbs: path.join(
        compat.origin === 'user' ? os.homedir() : root,
        compat.sourceDir,
        compat.skillsSubDir,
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

/**
 * 读取并挂载 .yuna-workspace 组合工作区文件（openWorkspaceFile 与 openPath 自动路由共用）：
 * 文件内容优先组装 folders，主项目目录校验通过后写快照并把文件路径置顶 recents。
 * 同身份工作区已在当前挂载态时幂等短路（不重写快照/recents，防止第二窗口重置全局快照）。
 * 窗口级隔离（windowScopedWinId 传入时）：仅注册窗口根 + 写身份键 refs 记忆，不切换全局快照。
 */
async function openWorkspaceFileByPath(
  target: string,
  opts?: { windowScopedWinId?: string },
): Promise<IdeWorkspaceRpcResp> {
  const abs = path.resolve(target);
  let content: string;
  try {
    content = await fs.readFile(abs, 'utf-8');
  } catch {
    return { ok: false, error: 'path-not-found' };
  }
  const parsed = parseWorkspaceFileContent(content, abs);
  if (!parsed.ok) {
    return { ok: false, error: parsed.error };
  }
  try {
    const stat = await fs.stat(parsed.mainRoot);
    if (!stat.isDirectory()) {
      return { ok: false, error: 'not-a-directory' };
    }
  } catch {
    return { ok: false, error: 'path-not-found' };
  }
  // info 打开 .yuna-workspace 文件 → file 身份：refs 记忆直接挂 file 键（applyFolders 传身份键）
  const identity = workspaceFileIdentityOf(abs);
  const windowScopedWinId = opts?.windowScopedWinId;
  // info 幂等短路：窗口态按窗口身份比较，全局态按全局身份比较（防第二窗口重置挂载态）
  if (
    identity ===
    (windowScopedWinId
      ? readIdeIdentityForWindow(windowScopedWinId)
      : readIdeWorkspaceIdentity())
  ) {
    return {
      ok: true,
      root: path.resolve(parsed.mainRoot),
      // info path 与 root 同值：渲染层统一按 r.path 消费（目录/文件挂载响应形状一致）
      path: path.resolve(parsed.mainRoot),
      configPath: abs,
      alreadyOpen: true,
    };
  }
  // info editor 窗口独立语义：refs 记忆按身份键写入（跨窗口共享），注册窗口根，不切换全局 root/identity
  if (windowScopedWinId) {
    const winSnapshot = readSnapshot();
    winSnapshot.refsByProject = {
      ...winSnapshot.refsByProject,
      [identity]: parsed.refEntries.map((r) => path.resolve(r.absPath)),
    };
    writeSnapshot(winSnapshot);
    registerWindowRoot(windowScopedWinId, parsed.mainRoot, abs);
    recordRecentPath(abs);
    // info 非 editor 窗口沿用既有全局语义：全局根/身份跟随本窗口挂载（未迁移的全局读者与重启种子依赖）
    if (!isEditorSurfaceWindow(windowScopedWinId)) {
      applyWorkspaceFileFolders(parsed.mainRoot, parsed.mainName, parsed.refEntries, identity);
      const afterScoped = readSnapshot();
      // info 挂载工作区文件即弃 untitled 临时态（与全局分支同语义）
      afterScoped.untitledConfigPath = null;
      writeSnapshot(afterScoped);
    }
    const scopedFolders = [
      buildFolder('main', parsed.mainRoot, parsed.mainName),
      ...parsed.refEntries.map((r) => buildFolder('reference', r.absPath, r.name)),
    ];
    const scopedHasCustomName =
      Boolean(parsed.mainName) || parsed.refEntries.some((e) => e.name);
    return {
      ok: true,
      root: path.resolve(parsed.mainRoot),
      path: path.resolve(parsed.mainRoot),
      configPath: abs,
      ...(scopedHasCustomName ? { folders: scopedFolders } : {}),
    };
  }
  // info 文件夹自定义名响应层组装（name 不入库；parsed folders 带 name 时渲染层立即展示）
  const respFolders = applyWorkspaceFileFolders(
    parsed.mainRoot,
    parsed.mainName,
    parsed.refEntries,
    identity,
  );
  const after = readSnapshot();
  after.untitledConfigPath = null;
  after.recents = [abs, ...after.recents.filter((p) => p !== abs)].slice(0, recentsLimit());
  writeSnapshot(after);
  // info folders 仅在文件携带自定义名时返回（纯路径文件的渲染层消费 workspace:get 即可）
  const hasCustomName = Boolean(parsed.mainName) || parsed.refEntries.some((e) => e.name);
  return {
    ok: true,
    root: path.resolve(parsed.mainRoot),
    // info path 与 root 同值：渲染层统一按 r.path 消费（目录/文件挂载响应形状一致）
    path: path.resolve(parsed.mainRoot),
    configPath: abs,
    ...(hasCustomName ? { folders: respFolders } : {}),
  };
}

/** 判定两个绝对路径是否等价（Windows 忽略大小写；用于旧默认根升级判定） */
function sameAbsolutePath(left: string, right: string): boolean {
  if (!left || !right) {
    return false;
  }
  const normalize = (value: string): string => {
    const resolved = path.resolve(value);
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  };
  return normalize(left) === normalize(right);
}

/** 判定调用方是否携带窗口身份（窗口级工作区语义；无身份才走全局快照 legacy 路径） */
function hasWindowScope(yunaWinId: string): boolean {
  return Boolean(yunaWinId);
}

/**
 * 判定调用方是否为 editor surface 独立窗口：
 * editor 窗口挂载/关闭一律不写全局「上次工作区」（编辑器页面与其他窗口彻底解耦）。
 */
function isEditorSurfaceWindow(yunaWinId: string): boolean {
  return hasWindowScope(yunaWinId) && getYunaWindowSurfaceById(yunaWinId) === 'editor';
}

/** /ide/workspace/rpc 入口：IDE 工作区目录挂载、文件树与磁盘读写 */
export default async function (props: Props): Promise<IdeWorkspaceRpcResp> {
  const body = (props?.requestBody?.body ?? {}) as Record<string, unknown>;
  const action = asString(body.action);
  const yunaWinId = asString(body.yunaWinId);
  const args = Array.isArray(body.args) ? body.args : [];
  const snapshot = readSnapshot();
  // info 窗口级工作区隔离：有窗口身份按自身条目解析（含显式空工作区），仅无窗口身份才回落全局快照
  const root = readIdeRootForWindow(yunaWinId);
  // info 窗口根注册表条目：.yuna-workspace 文件挂载需按 configPath 组装 folder
  const winRootEntry = readWindowRootEntryForCaller(yunaWinId);
  // info folder 列表：窗口条目存在按窗口组装（身份按条目派生），无窗口身份按全局快照组装
  const folders = winRootEntry
    ? buildFoldersForWindowEntry(snapshot, winRootEntry)
    : buildCurrentFolders(snapshot);

  switch (action) {
    // info 当前工作区根与 folder 列表（无挂载时 root 为 null，渲染层展示欢迎引导）
    case 'workspace:get':
      return {
        ok: true,
        root,
        // info 各 folder 同步存在性检查（失联检测：目录不可达时保留条目，由渲染层降级展示）
        folders: folders.map((f) => ({ ...f, exists: nodeFsExistsSync(f.absPath) })),
        // info 来源工作区文件绝对路径（扩展宿主多根投射用；无挂载来源为 null）
        configPath: winRootEntry?.configPath ?? null,
        // info 已注册窗口按自身挂载来源返回 untitled 标记（editor 窗口不读全局 untitled 态）
        untitledConfigPath: winRootEntry
          ? winRootEntry.configPath && isUntitledConfigPath(winRootEntry.configPath)
            ? winRootEntry.configPath
            : null
          : snapshot.untitledConfigPath,
      };

    // info 全局默认工作区兜底：默认使用 <用户主目录>/yuna-ai（旧主目录根自动升级）
    // info 幂等：已登记窗口（含显式关闭的空根）保持自身语义；全局已有根直接复用，不覆盖用户选择
    case 'workspace:ensureGlobalRoot': {
      /** 旧默认全局根（用户主目录，用于升级判定） */
      const homeRoot = path.resolve(os.homedir());
      /** 新的全局默认根（<home>/yuna-ai，四个抽屉工作区的父目录） */
      const yunaRoot = yunaAiRootPath();
      // info 确保 yuna-ai 与四个抽屉工作区目录存在
      ensureYunaAiWorkspaces();
      // info 已登记窗口按自身条目返回（显式空根窗口不回填，避免破坏关闭工作区语义）
      const registeredEntry = hasWindowScope(yunaWinId)
        ? readWindowRootEntry(yunaWinId)
        : undefined;
      // info 旧版默认根（主目录）视为需要升级，其余显式选择保持原样
      const registeredNeedsUpgrade =
        Boolean(registeredEntry?.root) && sameAbsolutePath(registeredEntry?.root ?? '', homeRoot);
      if (registeredEntry && !registeredNeedsUpgrade) {
        return { ok: true, root: registeredEntry.root, created: false };
      }
      const existingRoot = snapshot.root ? path.resolve(snapshot.root) : null;
      // info 旧版默认根（主目录）升级为 yuna-ai；其它用户选择直接复用
      const existingNeedsUpgrade = Boolean(existingRoot) && sameAbsolutePath(existingRoot ?? '', homeRoot);
      if (existingRoot && !existingNeedsUpgrade) {
        // info 未登记窗口接入现有全局根，保证各入口共享同一工作区
        if (hasWindowScope(yunaWinId)) {
          registerWindowRoot(yunaWinId, existingRoot);
        }
        return { ok: true, root: existingRoot, created: false };
      }
      snapshot.root = yunaRoot;
      snapshot.identity = folderIdentityOf(yunaRoot);
      writeSnapshot(snapshot);
      // info 最近列表置顶（归一键去重，重复调用不产生重复条目）
      recordRecentPath(yunaRoot);
      if (hasWindowScope(yunaWinId)) {
        registerWindowRoot(yunaWinId, yunaRoot);
      }
      return { ok: true, root: yunaRoot, created: true };
    }

    // info 解析抽屉固定工作区（<home>/yuna-ai/<入口名>）：目录不存在时自动创建
    case 'workspace:resolveFeatureRoot': {
      /** 抽屉入口标识（edge / terminal / terminal-integration / wallpaper） */
      const feature = asString(argAt(args, 0)).trim();
      /** 固定工作区绝对路径 */
      const featureRoot = resolveYunaAiFeatureRoot(feature);
      if (!featureRoot) {
        return { ok: false, error: 'invalid-feature' };
      }
      return { ok: true, path: featureRoot };
    }

    // info 添加参考项目（校验：绝对路径/存在/目录/与主根及既有参考根无嵌套/去重；按主项目记忆持久化）
    case 'workspace:addReference': {
      // info args[1]=mainPath（可选）：为历史主项目绑定参考项目；缺省回落当前 root（既有语义）
      const mainPathRaw = asString(argAt(args, 1)).trim();
      let baseMain = root;
      if (mainPathRaw) {
        if (!path.isAbsolute(mainPathRaw)) {
          return { ok: false, error: 'invalid-path' };
        }
        const mainAbs = path.resolve(mainPathRaw);
        try {
          const mainStat = await fs.stat(mainAbs);
          if (!mainStat.isDirectory()) {
            return { ok: false, error: 'not-a-directory' };
          }
        } catch {
          return { ok: false, error: 'path-not-found' };
        }
        baseMain = mainAbs;
      }
      if (!baseMain) {
        return { ok: false, error: 'no-workspace' };
      }
      const raw = asString(argAt(args, 0)).trim();
      if (!raw) {
        return { ok: false, error: 'invalid-path' };
      }
      if (!path.isAbsolute(raw)) {
        return { ok: false, error: 'invalid-path' };
      }
      const abs = path.resolve(raw);
      try {
        const stat = await fs.stat(abs);
        if (!stat.isDirectory()) {
          return { ok: false, error: 'not-a-directory' };
        }
      } catch {
        return { ok: false, error: 'path-not-found' };
      }
      if (normRootKey(abs) === normRootKey(baseMain)) {
        return { ok: false, error: 'same-as-main' };
      }
      if (isNestedPath(abs, baseMain)) {
        return { ok: false, error: 'nested-with-main' };
      }
      // info 参考记忆按身份键读取（folder 态清单文件优先，存量裸键兼容回退）；查重/嵌套/写入统一用同一份列表。
      // info mainPath 指定历史主项目时用其 folder 键（历史项目自身身份，与当前挂载身份无关）
      // info 身份键按调用窗口解析（editor 窗口按自身根身份绑定参考记忆）
      const currentKey = mainPathRaw
        ? folderIdentityOf(baseMain)
        : readIdeIdentityForWindow(yunaWinId) ?? folderIdentityOf(baseMain);
      const existing = readRefsForIdentityWithFile(snapshot, currentKey);
      if (existing.some((p) => normRootKey(p) === normRootKey(abs))) {
        return { ok: false, error: 'already-referenced' };
      }
      if (existing.some((p) => isNestedPath(abs, p))) {
        return { ok: false, error: 'nested-with-reference' };
      }
      // info 操作前的载体文件（身份升级前解析）：添加成功后同步回写，保持文件与记忆一致；
      // info 否则文件停留在旧列表，后续移除会因文件与记忆分叉而放弃回写，被移除项在重开时复活
      const carrierConfigPath = mainPathRaw
        ? null
        : resolveWorkspaceCarrierPath({
            windowConfigPath: winRootEntry?.configPath,
            windowRegistered: Boolean(winRootEntry),
            globalUntitledPath: snapshot.untitledConfigPath,
            yunaWinId,
          });
      const carrierParsed = carrierConfigPath
        ? await readRewritableCarrier(carrierConfigPath, baseMain, existing)
        : null;
      const refsAfterAdd = [...existing, abs];
      snapshot.refsByProject = {
        ...snapshot.refsByProject,
        [currentKey]: refsAfterAdd,
      };
      // info 清单文件双写：folder 目录身份时落盘主项目内 .yuna/references.json（跨实例共享权威）；
      // info 身份升级搬键不清文件（文件保留为目录态持久记忆，重开目录时参考项目按主项目记忆复活）
      await syncWorkspaceRefsFile(currentKey, refsAfterAdd);
      // info 单向身份升级（仅作用于当前挂载工作区；mainPath 历史绑定不升级当前身份）：
      // folder 态绑定首个子项目 → 创建 untitled 临时工作区文件，身份随之切换；
      // refs 记忆同步从 folder 键搬到 untitled 键（身份即存储边界）；
      // untitled 态再添加 → 同步重写临时文件内容（保持 refs 与文件一致，保存时不丢）
      // info 窗口级：本窗口挂载切到临时文件（身份随 configPath 派生）；全局快照同步标记（镜像/重启种子）
      // info 仅「纯目录态」升级：已保存工作区文件身份（file:）在原文件上继续维护记忆，不再另建
      // info untitled 临时文件，否则身份漂移到临时文件后，移除只回写临时文件、原文件残留已删项而复活
      const currentIsFolderIdentity = currentKey === folderIdentityOf(baseMain);
      // info 活跃 untitled 载体：窗口级取本窗口挂载来源，全局级取快照标记
      const activeUntitledPath = hasWindowScope(yunaWinId)
        ? winRootEntry?.configPath ?? null
        : snapshot.untitledConfigPath;
      if (currentIsFolderIdentity && !mainPathRaw && !activeUntitledPath) {
        const dir = untitledWorkspacesDir();
        await fs.mkdir(dir, { recursive: true });
        const configPath = path.join(
          dir,
          `${Date.now()}-${randomUUID().slice(0, 8)}.yuna-workspace`,
        );
        const nextRefs = snapshot.refsByProject[currentKey] ?? [];
        await fs.writeFile(
          configPath,
          serializeUntitledFolders([baseMain, ...nextRefs]),
          'utf-8',
        );
        const identityAfter = workspaceFileIdentityOf(configPath);
        if (hasWindowScope(yunaWinId)) {
          // info 窗口级：本窗口挂载切到临时文件（全局 root/identity/untitled 态保持不变）
          registerWindowRoot(yunaWinId, baseMain, configPath);
        } else {
          // info 无窗口身份（legacy 调用）：写入全局快照
          snapshot.untitledConfigPath = configPath;
          snapshot.identity = identityAfter;
        }
        if (currentKey !== identityAfter) {
          delete snapshot.refsByProject[currentKey];
          snapshot.refsByProject[identityAfter] = nextRefs;
          // info 升级即迁移：主项目 folder 键下的会话等归属数据随身份切换搬到 untitled 键
          // （用户决策：绑定子项目升级为工作区，对话记录绑定新工作区，与原主项目独立）
          runIdentityMigrationSinks(currentKey, identityAfter);
        }
      } else if (!mainPathRaw && root && activeUntitledPath) {
        await fs.writeFile(
          activeUntitledPath,
          serializeUntitledFolders([root, ...snapshot.refsByProject[currentKey] ?? []]),
          'utf-8',
        );
      }
      // info 载体回写：把含新增项的记忆写回载体文件（保留文件中已有的条目自定义名）
      if (carrierConfigPath && carrierParsed) {
        await rewriteWorkspaceCarrier({
          carrierPath: carrierConfigPath,
          parsed: carrierParsed,
          mainRoot: baseMain,
          refPaths: refsAfterAdd,
        });
      }
      writeSnapshot(snapshot);
      // info 参考项目新增后广播：其它窗口（如 editor 窗口）据此刷新资源管理器根清单
      broadcastToYunaWindows('yuna-shell:workspaceRefsChanged');
      return { ok: true, folder: buildFolder('reference', abs) };
    }

    // info 移除参考项目（主项目禁止移除；未知键拒绝；记忆按当前身份键收缩；身份单向不降级）
    case 'workspace:removeReference': {
      if (!root) {
        return { ok: false, error: 'no-workspace' };
      }
      const key = asString(argAt(args, 0)).trim();
      if (!key) {
        return { ok: false, error: 'invalid-path' };
      }
      if (key === MAIN_ROOT_KEY) {
        return { ok: false, error: 'cannot-remove-main' };
      }
      // info 身份键必须与 addReference / folders 组装同源：按调用窗口解析（editor 窗口独立项目下
      // info 窗口身份 ≠ 全局身份，读全局身份会落到错误的 refs 键，导致「看得见却删不掉」报 not-referenced）
      const mainKey = readIdeIdentityForWindow(yunaWinId) ?? folderIdentityOf(root);
      // info 基底清单文件优先：另一实例写入文件的项在当前实例同样可见可删（防 store 分叉后 not-referenced）
      const existing = readRefsForIdentityWithFile(snapshot, mainKey);
      const next = existing.filter((p) => normRootKey(p) !== key);
      if (next.length === existing.length) {
        return { ok: false, error: 'not-referenced' };
      }
      snapshot.refsByProject = { ...snapshot.refsByProject, [mainKey]: next };
      // info 清单文件双写：folder 目录身份时落盘收缩后清单（空清单也显式落盘，防被移除项经文件通道复活）；
      // info untitled/file 身份不接管（载体回写负责）
      await syncWorkspaceRefsFile(mainKey, next);
      // info 单向语义：移除全部子项目不降级身份（untitled 临时文件保留，可继续保存或继续编辑）
      writeSnapshot(snapshot);
      // info 记忆载体回写：把收缩后的参考列表写回载体文件（.yuna-workspace），否则重开/冷启动
      // info 按旧文件内容恢复，被移除项复活；文件与记忆分叉（用户手工编辑过）时放弃回写
      const carrierConfigPath = resolveWorkspaceCarrierPath({
        windowConfigPath: winRootEntry?.configPath,
        windowRegistered: Boolean(winRootEntry),
        globalUntitledPath: snapshot.untitledConfigPath,
        yunaWinId,
      });
      const carrierParsed = carrierConfigPath
        ? await readRewritableCarrier(carrierConfigPath, root, existing)
        : null;
      if (carrierConfigPath && carrierParsed) {
        await rewriteWorkspaceCarrier({
          carrierPath: carrierConfigPath,
          parsed: carrierParsed,
          mainRoot: root,
          refPaths: next,
        });
      }
      // info 参考项目移除后广播：其它窗口（如 editor 窗口）据此刷新资源管理器根清单
      broadcastToYunaWindows('yuna-shell:workspaceRefsChanged');
      return { ok: true };
    }

    // info 参考项目排序（多根资源管理器拖拽重排；仅参考项目可重排，主项目恒置首）
    case 'workspace:reorderReferences': {
      if (!root) {
        return { ok: false, error: 'no-workspace' };
      }
      const orderRaw = argAt(args, 0);
      if (!Array.isArray(orderRaw)) {
        return { ok: false, error: 'invalid-order' };
      }
      const orderedKeys = orderRaw
        .filter((item): item is string => typeof item === 'string')
        .map((item) => item.trim())
        .filter(Boolean);
      const mainKey = readIdeIdentityForWindow(yunaWinId) ?? folderIdentityOf(root);
      const existing = readRefsForIdentityWithFile(snapshot, mainKey);
      const reordered = reorderReferencePaths(existing, orderedKeys);
      if (!reordered.ok) {
        return { ok: false, error: reordered.error };
      }
      const next = reordered.refs;
      if (reordered.unchanged) {
        return { ok: true };
      }
      snapshot.refsByProject = { ...snapshot.refsByProject, [mainKey]: next };
      await syncWorkspaceRefsFile(mainKey, next);
      writeSnapshot(snapshot);
      // info 载体文件回写：保持文件顺序与内存记忆一致
      const carrierConfigPath = resolveWorkspaceCarrierPath({
        windowConfigPath: winRootEntry?.configPath,
        windowRegistered: Boolean(winRootEntry),
        globalUntitledPath: snapshot.untitledConfigPath,
        yunaWinId,
      });
      const carrierParsed = carrierConfigPath
        ? await readRewritableCarrier(carrierConfigPath, root, existing)
        : null;
      if (carrierConfigPath && carrierParsed) {
        await rewriteWorkspaceCarrier({
          carrierPath: carrierConfigPath,
          parsed: carrierParsed,
          mainRoot: root,
          refPaths: next,
        });
      }
      broadcastToYunaWindows('yuna-shell:workspaceRefsChanged');
      return { ok: true };
    }

    // info 创建 untitled 组合工作区（folders[0]=主项目；写临时 .yuna-workspace 绝对路径版本）
    case 'workspace:createUntitled': {
      const rawFolders = Array.isArray(argAt(args, 0)) ? (argAt(args, 0) as unknown[]) : [];
      const folderPaths = rawFolders
        .filter((p): p is string => typeof p === 'string' && p.trim() !== '')
        .map((p) => path.resolve(p));
      if (folderPaths.length === 0) {
        return { ok: false, error: 'invalid-folders' };
      }
      // info 逐目录存在性校验（主项目与参考项目都必须存在且为目录）
      for (const dir of folderPaths) {
        try {
          const stat = await fs.stat(dir);
          if (!stat.isDirectory()) {
            return { ok: false, error: 'not-a-directory' };
          }
        } catch {
          return { ok: false, error: 'path-not-found' };
        }
      }
      const [mainRoot, ...refs] = folderPaths;
      const dir = untitledWorkspacesDir();
      await fs.mkdir(dir, { recursive: true });
      const configPath = path.join(dir, `${Date.now()}-${randomUUID().slice(0, 8)}.yuna-workspace`);
      await fs.writeFile(configPath, serializeUntitledFolders(folderPaths), 'utf-8');
      // info 窗口级：登记本窗口根与临时文件来源（身份按 configPath 派生），读取侧不回落全局
      if (hasWindowScope(yunaWinId)) {
        registerWindowRoot(yunaWinId, mainRoot, configPath);
        // info refs 记忆按 untitled 身份键落库（跨窗口共享）
        const seed = readSnapshot();
        seed.refsByProject = {
          ...seed.refsByProject,
          [workspaceFileIdentityOf(configPath)]: refs.map((p) => path.resolve(p)),
        };
        // info 非 editor 窗口沿用既有全局语义：全局根/身份/untitled 态跟随（未迁移的全局读者与重启种子依赖）
        if (!isEditorSurfaceWindow(yunaWinId)) {
          seed.root = path.resolve(mainRoot);
          seed.identity = workspaceFileIdentityOf(configPath);
          seed.untitledConfigPath = configPath;
        }
        // info 临时工作区补入最近列表（跨窗口共享）：未命名组合工作区无其他 UI 入口，
        // info 不收录则重启后无法从「最近打开」找回，其下历史会话列表将不可见
        seed.recents = [configPath, ...seed.recents.filter((p) => p !== configPath)].slice(
          0,
          recentsLimit(),
        );
        writeSnapshot(seed);
        return { ok: true, configPath, root: path.resolve(mainRoot) };
      }
      // info 无窗口身份（legacy 调用）：写入全局快照
      applyFoldersToSnapshot(mainRoot, refs, workspaceFileIdentityOf(configPath));
      const after = readSnapshot();
      after.untitledConfigPath = configPath;
      after.identity = workspaceFileIdentityOf(configPath);
      // info 临时工作区补入最近列表：未命名组合工作区无其他 UI 入口，不收录则重启后无法从「最近打开」找回
      after.recents = [configPath, ...after.recents.filter((p) => p !== configPath)].slice(
        0,
        recentsLimit(),
      );
      writeSnapshot(after);
      return { ok: true, configPath, root: path.resolve(mainRoot) };
    }

    // info 保存 untitled 组合工作区（默认主项目父目录；绝对路径改写相对基准=文件所在目录；加入 recents）
    case 'workspace:saveUntitled': {
      if (!root) {
        return { ok: false, error: 'no-workspace' };
      }
      const current = readSnapshot();
      // info 参考记忆按调用窗口身份键取（窗口级隔离：editor 窗口挂载临时文件时用窗口身份，不读全局身份）
      const identityBefore = readIdeIdentityForWindow(yunaWinId) ?? folderIdentityOf(root);
      const refPaths = readRefsForIdentity(current, identityBefore);
      const rawTarget = asString(argAt(args, 0)).trim();
      const targetPath = path.resolve(
        rawTarget || path.join(path.dirname(root), `${path.basename(root)}.yuna-workspace`),
      );
      if (!targetPath.toLowerCase().endsWith(WORKSPACE_FILE_EXT)) {
        return { ok: false, error: 'invalid-workspace-file-ext' };
      }
      await fs.mkdir(path.dirname(targetPath), { recursive: true });
      await fs.writeFile(
        targetPath,
        serializeWorkspaceFoldersForSave({
          mainRoot: root,
          refPaths,
          targetDir: path.dirname(targetPath),
        }),
        'utf-8',
      );
      // info 身份迁移：untitled:<tmp> → file:<target>；refs 记忆与 threads 会话一并搬移（保留用户数据）
      const identityAfter = workspaceFileIdentityOf(targetPath);
      // info 共享身份守卫：窗口身份与全局身份重合时（同根目录挂载），全局槽属于 agent/host
      // info 窗口，只复制到新身份，不得清空全局槽或级联迁移其会话；未注册窗口的全局保存路径不受此守卫影响
      // info 共享槽判定：本窗口身份与全局身份重合，或该身份仍被其他窗口持有
      // info（多窗口打开同一 .yuna-workspace 文件 / 同根目录）时只复制到新身份，不得清空共享槽
      const sharedSlot =
        Boolean(winRootEntry?.root) &&
        (identityBefore === readIdeWorkspaceIdentity() ||
          hasOtherWindowHoldingIdentity(identityBefore, yunaWinId));
      if (identityBefore !== identityAfter) {
        const refs = readRefsForIdentity(current, identityBefore);
        if (refs.length > 0) {
          if (!sharedSlot) {
            delete current.refsByProject[identityBefore];
          }
          current.refsByProject = { ...current.refsByProject, [identityAfter]: refs };
        }
        if (!sharedSlot) {
          runIdentityMigrationSinks(identityBefore, identityAfter);
        }
      }
      // info 最近列表全局共享（保存出的工作区文件对其它窗口同样可复用）
      current.recents = [targetPath, ...current.recents.filter((p) => p !== targetPath)].slice(
        0,
        recentsLimit(),
      );
      // info 窗口级隔离：有窗口身份只把自身挂载切到已保存文件（configPath 更新），不切换全局 root/identity/untitled 态
      if (winRootEntry) {
        writeSnapshot(current);
        const prevConfigPath = winRootEntry.configPath;
        registerWindowRoot(yunaWinId, root, targetPath);
        // info 旧 untitled 临时文件随保存作废：删除以免 userData/workspaces 累积孤儿文件
        if (
          prevConfigPath &&
          isUntitledConfigPath(prevConfigPath) &&
          normRootKey(prevConfigPath) !== normRootKey(targetPath)
        ) {
          await fs.rm(prevConfigPath, { force: true }).catch(() => undefined);
        }
        return { ok: true, configPath: targetPath };
      }
      // info 全局语义：保存后 untitled 临时态清除，身份转为稳定文件路径
      const prevUntitledPath = current.untitledConfigPath;
      current.untitledConfigPath = null;
      current.identity = identityAfter;
      writeSnapshot(current);
      // info 旧 untitled 临时文件随保存作废（与窗口分支对称）
      if (
        prevUntitledPath &&
        isUntitledConfigPath(prevUntitledPath) &&
        normRootKey(prevUntitledPath) !== normRootKey(targetPath)
      ) {
        await fs.rm(prevUntitledPath, { force: true }).catch(() => undefined);
      }
      return { ok: true, configPath: targetPath };
    }

    // info 原生保存对话框：untitled 组合工作区另存路径选择（默认主项目父目录/<主项目名>.yuna-workspace；
    // info 退出保存链路：Save 键 → 系统对话框选路径 → saveUntitled 落盘）
    case 'workspace:pickSaveUntitledPath': {
      if (!root) {
        return { ok: false, error: 'no-workspace' };
      }
      const parent = getYunaWindowById(yunaWinId) ?? undefined;
      const options = {
        title: '保存工作区',
        defaultPath: path.join(path.dirname(root), `${path.basename(root)}${WORKSPACE_FILE_EXT}`),
        filters: [{ name: 'Yuna Workspace', extensions: ['yuna-workspace'] }],
      };
      const result = parent
        ? await dialog.showSaveDialog(parent, options)
        : await dialog.showSaveDialog(options);
      if (result.canceled || !result.filePath) {
        return { ok: false, canceled: true };
      }
      return { ok: true, path: result.filePath };
    }

    // info 丢弃 untitled 组合工作区（删临时文件 + 清快照标记；参考项目记忆保留由用户手动移除）
    case 'workspace:discardUntitled': {
      // info 窗口级隔离：已注册窗口只丢弃自身挂载的临时文件并回落目录身份，不删全局临时文件、不动全局 untitled 态；
      // info 已注册但无项目（空窗口）或非临时文件挂载视为无未保存组合工作区 → 无副作用成功
      if (winRootEntry) {
        const winConfigPath = winRootEntry.configPath;
        if (!winRootEntry.root || !winConfigPath || !isUntitledConfigPath(winConfigPath)) {
          return { ok: true };
        }
        await fs.rm(winConfigPath, { force: true }).catch(() => undefined);
        // info 窗口身份回落（untitled:<tmp> → 目录身份）：refs 记忆随身份迁移，否则参考项目在窗口内失联
        const winSnap = readSnapshot();
        const fromIdentity = workspaceFileIdentityOf(winConfigPath);
        registerWindowRoot(yunaWinId, winRootEntry.root, null);
        const toIdentity =
          readIdeIdentityForWindow(yunaWinId) ?? folderIdentityOf(winRootEntry.root);
        const winRefs = readRefsForIdentity(winSnap, fromIdentity);
        if (winRefs.length > 0 && toIdentity !== fromIdentity) {
          // info 目标身份槽可能已有记忆（同根窗口身份与全局身份重合）：合并去重，不覆盖；
          // info 合并基底清单文件优先——sync 文件时以 merged 全量落盘，基底缺文件项会冲掉另一实例写入的清单
          const merged = [...readRefsForIdentityWithFile(winSnap, toIdentity)];
          for (const p of winRefs) {
            if (!merged.some((q) => normRootKey(q) === normRootKey(p))) {
              merged.push(p);
            }
          }
          delete winSnap.refsByProject[fromIdentity];
          winSnap.refsByProject = { ...winSnap.refsByProject, [toIdentity]: merged };
          // info 回落目标为 folder 目录身份时同步清单文件（否则回落 refs 与文件失联，跨实例不一致）
          await syncWorkspaceRefsFile(toIdentity, merged);
          // info 会话归属随身份回落；但回落目标与全局身份重合时，迁移会把窗口临时工作区的
          // info 会话并入全局线程列表（跨窗口泄漏），故仅非共享目标身份才迁移
          if (toIdentity !== readIdeWorkspaceIdentity()) {
            runIdentityMigrationSinks(fromIdentity, toIdentity);
          }
        }
        writeSnapshot(winSnap);
        return { ok: true };
      }
      const current = readSnapshot();
      const tempPath = current.untitledConfigPath;
      if (tempPath) {
        await fs.rm(tempPath, { force: true }).catch(() => undefined);
      }
      current.untitledConfigPath = null;
      writeSnapshot(current);
      return { ok: true };
    }

    // info 打开 .yuna-workspace 文件（相对路径基准=文件所在目录；文件内容优先组装 folders）
    case 'workspace:openWorkspaceFile': {
      const target = asString(argAt(args, 0)).trim();
      if (!target) {
        return { ok: false, error: 'invalid-open-path' };
      }
      return openWorkspaceFileByPath(target, {
        windowScopedWinId: hasWindowScope(yunaWinId) ? yunaWinId : undefined,
      });
    }

    // info 纯目录选择（无挂载副作用）：仅返回所选路径；需要「选择即挂载为主项目」语义时用 workspace:pickFolder
    case 'workspace:pickDirectory': {
      const picked = await pickDirectory(yunaWinId);
      if (!picked.ok || !picked.path) {
        return { ok: false, canceled: picked.canceled === true };
      }
      return { ok: true, path: picked.path };
    }

    // info 原生目录选择并挂载为主项目
    case 'workspace:pickFolder': {
      const picked = await pickDirectory(yunaWinId);
      if (!picked.ok || !picked.path) {
        return { ok: false, canceled: picked.canceled === true };
      }
      // info 窗口级工作区：登记本窗口根；读取侧一律按窗口条目解析，不回落全局
      if (hasWindowScope(yunaWinId)) {
        registerWindowRoot(yunaWinId, picked.path);
        if (isEditorSurfaceWindow(yunaWinId)) {
          // info editor 窗口不写全局工作区，仅把该目录置顶全局最近列表（recents 跨窗口共享）
          recordRecentPath(picked.path);
        } else {
          // info 非 editor 窗口沿用既有全局语义：同步全局「上次工作区」
          // info（未迁移的全局读者如插件项目根/快照文件解析，以及重启恢复种子依赖该字段）
          updateRoot(picked.path);
        }
        return { ok: true, path: path.resolve(picked.path) };
      }
      // info 无窗口身份（legacy 调用）：挂载即切全局快照
      const mountedRoot = updateRoot(picked.path);
      return { ok: true, path: mountedRoot };
    }

    // info 打开指定目录为工作区（最近列表项复选）；.yuna-workspace 文件自动路由组合工作区语义
    case 'workspace:openPath': {
      const target = asString(argAt(args, 0));
      if (!target) {
        return { ok: false, error: 'invalid-open-path' };
      }
      // info workspace 文件后缀 → 组合工作区打开（editor 窗口走窗口级隔离语义）
      if (target.toLowerCase().endsWith(WORKSPACE_FILE_EXT)) {
        return openWorkspaceFileByPath(target, {
          windowScopedWinId: hasWindowScope(yunaWinId) ? yunaWinId : undefined,
        });
      }
      try {
        const stat = await fs.stat(target);
        if (!stat.isDirectory()) {
          return { ok: false, error: 'not-a-directory' };
        }
      } catch {
        return { ok: false, error: 'path-not-found' };
      }
      // info 窗口级工作区：登记本窗口根；读取侧一律按窗口条目解析，不回落全局
      if (hasWindowScope(yunaWinId)) {
        registerWindowRoot(yunaWinId, target);
        if (isEditorSurfaceWindow(yunaWinId)) {
          // info editor 窗口（编辑器页面）不写全局工作区，仅把该目录置顶全局最近列表
          recordRecentPath(target);
        } else {
          // info 非 editor 窗口沿用既有全局语义：同步全局「上次工作区」
          updateRoot(target);
        }
        return { ok: true, path: path.resolve(target) };
      }
      // info 无窗口身份（legacy 调用）：挂载即切全局快照
      const mountedRoot = updateRoot(target);
      return { ok: true, path: mountedRoot };
    }

    // info editor 窗口独立语义：打开工作区目标决策（同根去重 / 聚焦持有窗口 / 调用方自行挂载）
    case 'workspace:openWorkspaceTarget': {
      const target = asString(argAt(args, 0));
      if (!target) {
        return { ok: false, error: 'invalid-open-path' };
      }
      const decision = resolveWorkspaceOpenTarget({
        targetAbs: target,
        callerWinId: yunaWinId,
        callerRoot: root,
        // info 仅 editor 持有窗口触发聚焦；agent/host 持有的项目允许 editor 窗口共存打开（双开主场景）
        holderSurfaceOf: getYunaWindowSurfaceById,
      });
      if (decision.action === 'focus') {
        const focused = await focusYunaWindowById(decision.winId);
        // info 持有窗口已销毁但注册表未及时注销：回退调用方自行挂载
        if (!focused) {
          return { ok: true, action: 'open' };
        }
      }
      return { ok: true, action: decision.action };
    }

    // info editor 窗口独立语义：打开文件目标决策（当前项目内 / 聚焦归属窗口并推送 / 以父目录新开项目窗口）
    case 'workspace:openFileTarget': {
      const fileAbs = asString(argAt(args, 0));
      if (!fileAbs) {
        return { ok: false, error: 'invalid-open-path' };
      }
      const decision = resolveFileOpenTarget({
        fileAbs,
        callerWinId: yunaWinId,
        callerRoot: root,
      });
      if (decision.action === 'focus') {
        const focused = await focusYunaWindowById(decision.winId, {
          openFileAbs: path.resolve(fileAbs),
        });
        if (!focused) {
          // info 持有窗口销毁竞态：注销脏条目并回退新建窗口语义（保证操作必有归属）
          unregisterWindowRoot(decision.winId);
          const hostWinId = resolveYunaWindowHostId(yunaWinId) ?? yunaWinId;
          const windowAction = createAsyncEditorWindow(hostWinId, {
            projectPath: path.dirname(path.resolve(fileAbs)),
            filePath: path.resolve(fileAbs),
          });
          return { ok: true, action: 'created', windowAction };
        }
        return { ok: true, action: 'focused' };
      }
      if (decision.action === 'new') {
        // info 始终新建 editor 窗口承载目标项目（聚焦复用语义已由 focus 分支处理）
        const hostWinId = resolveYunaWindowHostId(yunaWinId) ?? yunaWinId;
        const windowAction = createAsyncEditorWindow(hostWinId, {
          projectPath: decision.projectRoot,
          filePath: path.resolve(fileAbs),
        });
        return { ok: true, action: 'created', windowAction };
      }
      return { ok: true, action: 'current', relPath: decision.relPath };
    }

    // info 关闭工作区（保留最近列表；联动清理该根的 git 上下文快照缓存）
    case 'workspace:closeFolder': {
      // info 窗口级工作区：仅清本窗口根（不动其他窗口）；全局「上次工作区」种子同步清空（仅供重启恢复）
      if (hasWindowScope(yunaWinId)) {
        const closingRoot = readIdeRootForWindow(yunaWinId);
        if (closingRoot) {
          clearGitContextCacheForRoot(closingRoot);
        }
        registerWindowRoot(yunaWinId, null);
        // info 非 editor 窗口沿用既有全局语义：全局根同步清空（未迁移的全局读者与重启种子依赖）
        if (!isEditorSurfaceWindow(yunaWinId)) {
          const seed = readSnapshot();
          seed.root = null;
          writeSnapshot(seed);
        }
        return { ok: true };
      }
      const snapshot = readSnapshot();
      if (snapshot.root) {
        clearGitContextCacheForRoot(snapshot.root);
      }
      snapshot.root = null;
      writeSnapshot(snapshot);
      return { ok: true };
    }

    // info 最近工作区列表（逐项存在性过滤：已删除/不可达条目不再返回并同步修剪持久化列表。
    // info 目录条目返回 paths；.yuna-workspace 文件条目返回 workspaceFiles（组合工作区身份保留，
    // info 不再按 isDirectory 误删——最近列表的 workspace 文件身份语义）
    case 'workspace:listRecents': {
      const snapshot = readSnapshot();
      // info 逐项分类：目录条目 / workspace 文件条目 / 失效（null）
      const checks = await Promise.all(
        snapshot.recents.map(async (p): Promise<{ dir: string | null; wsFile: string | null } | null> => {
          const isWsFile = p.toLowerCase().endsWith(WORKSPACE_FILE_EXT);
          try {
            const stat = await fs.stat(p);
            if (isWsFile) {
              // info workspace 文件按文件存在性判定
              return stat.isFile() ? { dir: null, wsFile: p } : null;
            }
            return stat.isDirectory() ? { dir: p, wsFile: null } : null;
          } catch {
            return null;
          }
        }),
      );
      const kept = checks.filter((c): c is { dir: string | null; wsFile: string | null } => Boolean(c));
      const keptPaths = kept.map((c) => c.dir ?? c.wsFile ?? '');
      if (keptPaths.length !== snapshot.recents.length) {
        snapshot.recents = keptPaths;
        writeSnapshot(snapshot);
      }
      const paths = kept.map((c) => c.dir).filter((p): p is string => Boolean(p));
      const workspaceFiles = kept.map((c) => c.wsFile).filter((p): p is string => Boolean(p));
      // info 统一 MRU 序条目列表（IRecentlyOpened.workspaces 语义：目录与 workspace 文件
      // info 混排、保留原始最近打开顺序），供顶部菜单等需完整顺序的 UI 消费
      const recents = kept.map((c) =>
        c.wsFile
          ? { path: c.wsFile, kind: 'workspace' as const }
          : { path: c.dir as string, kind: 'folder' as const },
      );
      // info refsByPath：身份键 → 目录存在的参考项目记忆（供 agent 侧栏树级展示，避免 N+1 拉取；
      // 存量裸键迁移为 folder 身份键后输出，键形统一）
      // info 取值与键集均与 folders 同源：值走清单文件优先通道（folder 态仓库内 .yuna/references.json 为权威，
      // 跨实例一致），键集在 store 现存键之外补齐最近目录与当前主根——
      // 否则另一实例仅写入清单文件、本实例 store 无该键时，folders 可见而 refsByPath 缺项（展示与权威分叉）
      const refsByPath: Record<string, string[]> = {};
      const identityKeys = new Set<string>();
      for (const rawKey of Object.keys(snapshot.refsByProject)) {
        identityKeys.add(
          rawKey.startsWith('folder:') ||
            rawKey.startsWith('untitled:') ||
            rawKey.startsWith('file:')
            ? rawKey
            : `folder:${rawKey}`,
        );
      }
      for (const dir of [...paths, snapshot.root]) {
        if (dir) {
          identityKeys.add(folderIdentityOf(dir));
        }
      }
      for (const key of identityKeys) {
        const validRefs: string[] = [];
        for (const ref of readRefsForIdentityWithFile(snapshot, key)) {
          try {
            if ((await fs.stat(ref)).isDirectory()) {
              validRefs.push(ref);
            }
          } catch {
            // info 已删除的参考项目不返回
          }
        }
        if (validRefs.length > 0) {
          refsByPath[key] = validRefs;
        }
      }
      return { ok: true, paths, workspaceFiles, recents, refsByPath };
    }

    // info 清空最近打开列表（Clear Recently Opened 语义）
    case 'workspace:clearRecents': {
      const snapshot = readSnapshot();
      snapshot.recents = [];
      writeSnapshot(snapshot);
      return { ok: true };
    }

    // info 移除最近列表项
    case 'workspace:removeRecent': {
      const target = asString(argAt(args, 0));
      const snapshot = readSnapshot();
      snapshot.recents = snapshot.recents.filter((p) => p !== target);
      writeSnapshot(snapshot);
      return { ok: true };
    }

    // info 全量相对路径列表（按需拉取；仅文件，目录项由文件树按需加载；可选 rootKey 指向参考项目）
    case 'workspace:listFiles': {
      if (!root) {
        return { ok: false, error: 'no-workspace' };
      }
      const target = resolveChannelTarget(folders, rootKeyFromOptions(argAt(args, 0)), '');
      if (!target) {
        return { ok: false, error: 'path-outside-workspace' };
      }
      const all = await collectFiles(target.abs);
      const paths = all.filter((p) => !p.endsWith('/'));
      return { ok: true, paths };
    }

    // info 文件名模糊搜索（top-K；fuzzyScorer 评分排序 + 高亮区间 + 相对路径直接命中；
    // info git 变更/recent 提权；仅文件；工作区未挂载返回空；可选 rootKey 指向参考项目）
    case 'workspace:searchFiles': {
      const payload = asRecord(argAt(args, 0));
      const query = asString(payload.query).trim();
      const limit = typeof payload.limit === 'number' ? payload.limit : 60;
      if (!root || !query) {
        return { ok: true, items: [] };
      }
      const target = resolveChannelTarget(folders, rootKeyFromOptions(payload), '');
      if (!target) {
        return { ok: true, items: [] };
      }
      // info 读取渲染层透传的 git 变更路径（正斜杠相对路径）
      const gitChangedPaths = Array.isArray(payload.gitChangedPaths)
        ? payload.gitChangedPaths.filter((p): p is string => typeof p === 'string')
        : [];
      const recentPaths = Array.isArray(payload.recentPaths)
        ? payload.recentPaths.filter((p): p is string => typeof p === 'string')
        : [];
      const absRoot = target.abs;
      // info quickOpen 文件清单改由工作区文件索引单例提供（共享缓存/增量失效，避免各自全树重扫）
      const files = await getWorkspaceFileIndex().list(absRoot, {
        includeDotDirs: false,
        ignoreDirs: [...IGNORED_DIR_NAMES],
        maxFiles: MAX_SEARCH_FILES,
        followLinks: 'never',
        detail: 'minimal',
        order: 'path',
      });
      // info 相对路径/绝对路径直接命中校验：query 含分隔符时，命中者按原样置顶返回
      const resolveExactPath = (absOrRel: string): boolean => {
        const normalized = absOrRel.replace(/\\/g, '/').replace(/^\.\//, '');
        if (files.includes(normalized)) {
          return true;
        }
        return nodeFsExistsSync(path.join(absRoot, normalized));
      };
      const scored = searchScoredFiles(files, query, {
        limit,
        recentPaths,
        gitChangedPaths,
        resolveExactPath,
      });
      // info 参考项目结果经渲染层前缀化；此处仅标注 isReference（rootKey 由渲染层拼）
      const items = scored.map((it: ScoredFileItem) => ({
        path: it.path,
        label: it.label,
        description: it.description,
        recent: it.recent,
        gitChanged: it.gitChanged,
        labelHighlights: it.labelHighlights,
        descriptionHighlights: it.descriptionHighlights,
      }));
      return { ok: true, items };
    }

    // info 文件索引状态：绑定工作区文件索引单例（ready=已挂载且非构建中）
    case 'workspaceFileIndex:status': {
      const indexStatus = root ? getWorkspaceFileIndex().status(root) : 'building';
      return { ok: true, ready: !!root && indexStatus === 'ready', status: indexStatus, root };
    }

    // info 目录条目（文件树按需加载；目录优先按名排序；可选 rootKey 指向参考项目）
    case 'fs:listDir': {
      const rel = asString(argAt(args, 0));
      const listOptions = asRecord(argAt(args, 1));
      if (!root) {
        return { ok: false, error: 'no-workspace' };
      }
      const listRootKey = rootKeyFromOptions(argAt(args, 1));
      const target = resolveChannelTarget(folders, listRootKey, rel);
      if (!target) {
        return { ok: false, error: 'path-outside-workspace' };
      }
      try {
        const dirents = await fs.readdir(target.abs, { withFileTypes: true });
        // info 用户 files.exclude 模式 + 打开文件祖先豁免（explorer.autoReveal 同源可见性）
        const excludePatterns = Array.isArray(listOptions.excludePatterns)
          ? listOptions.excludePatterns.filter((p): p is string => typeof p === 'string')
          : [];
        const visibleRels = Array.isArray(listOptions.visibleRels)
          ? listOptions.visibleRels.filter((p): p is string => typeof p === 'string')
          : [];
        // info 仅应用 files.exclude 默认语义（.git/.svn/.hg/.DS_Store/Thumbs.db）；
        // info node_modules/dist/.yuna 等照常展示，保持与编辑器资源管理器一致
        const filtered = dirents.filter((ent) => {
          if (EXPLORER_EXCLUDED_NAMES.has(ent.name)) {
            return false;
          }
          const entryRel = rel ? `${rel}/${ent.name}` : ent.name;
          if (excludePatterns.length > 0 && isPathExcludedByGlobs(entryRel, ent.isDirectory(), excludePatterns)) {
            // info 已打开文件及其祖先目录不被 files.exclude 隐藏
            return visibleRels.some((v) => v === entryRel || v.startsWith(`${entryRel}/`));
          }
          return true;
        });
        // info 软链接标识与目标类型：Dirent 对链接不展开，需按目标 stat 判定目录/文件
        const resolved = await Promise.all(
          filtered.map(async (ent) => {
            /** 软链接标记（readdir 直读，无额外开销） */
            const symlink = ent.isSymbolicLink();
            /** 目录判定（软链接按目标类型修正；悬空链接按文件展示） */
            let isDirectory = ent.isDirectory();
            if (symlink) {
              try {
                isDirectory = (await fs.stat(path.join(target.abs, ent.name))).isDirectory();
              } catch {
                isDirectory = false;
              }
            }
            return {
              name: ent.name,
              isDirectory,
              rel: rel ? `${rel}/${ent.name}` : ent.name,
              ...(symlink ? { symlink: true } : {}),
            };
          }),
        );
        const entries = resolved.sort((a, b) =>
          a.isDirectory === b.isDirectory
            ? a.name.localeCompare(b.name)
            : a.isDirectory
              ? -1
              : 1,
        );
        // info 单目录条目超限截断（先排序后截取；返回 truncated/total 供前端显示占位行，向后兼容）
        const cut = truncateWithTotal(entries, DIR_LIST_MAX_ENTRIES);
        // info .gitignore 命中项只做标记不过滤（ignored=true 由前端置灰）；
        // info 渲染层传 ignored:false 时跳过 check-ignore 查询（关闭置灰装饰时省去 git 子进程开销）
        const wantIgnored = listOptions.ignored !== false;
        const ignored = wantIgnored
          ? await collectIgnoredNames(
              target.abs,
              cut.items.map((entry) => entry.name),
              listRootKey ?? 'main',
            )
          : EMPTY_NAME_SET;
        // info 排序需要修改时间时才逐个 stat（默认排序不读元数据）
        const withMetadata = listOptions.metadata === true;
        const withFlags = await Promise.all(
          cut.items.map(async (entry) => {
            const item: {
              name: string;
              isDirectory: boolean;
              rel: string;
              ignored: boolean;
              mtimeMs?: number;
            } = {
              ...entry,
              ignored: ignored.has(entry.name),
            };
            if (withMetadata) {
              try {
                const st = await fs.stat(`${target.abs}${path.sep}${entry.name}`);
                item.mtimeMs = st.mtimeMs;
              } catch {
                item.mtimeMs = 0;
              }
            }
            return item;
          }),
        );
        return { ok: true, entries: withFlags, truncated: cut.truncated, total: cut.total };
      } catch {
        return { ok: false, error: 'readdir-failed' };
      }
    }

    // info 文件元信息（媒体外部变更对账：size + mtimeMs；支持参考项目/外部文件）
    case 'fs:stat': {
      const rel = asString(argAt(args, 0));
      const statRootKey = rootKeyFromOptions(argAt(args, 1));
      const isExternalRead = statRootKey === EXTERNAL_ROOT_KEY;
      let abs = resolveExternalAbsPath(statRootKey, rel);
      if (!abs) {
        if (isExternalRead) {
          return { ok: false, error: 'path-outside-workspace' };
        }
        if (!root) {
          return { ok: false, error: 'no-workspace' };
        }
        abs = resolveChannelTarget(folders, statRootKey, rel)?.abs ?? null;
      }
      if (!abs) {
        return { ok: false, error: 'path-outside-workspace' };
      }
      try {
        const stat = await fs.stat(abs);
        return { ok: true, isFile: stat.isFile(), size: stat.size, mtimeMs: stat.mtimeMs };
      } catch {
        return { ok: false, error: 'not-found' };
      }
    }

    // info 媒体预览读取授权：校验媒体类型后签发短期 token（GET 端点凭 token 流式读取，支持外部文件）
    case 'workspace:mediaToken': {
      const payload = asRecord(argAt(args, 0));
      const rel = asString(payload.rel);
      const mediaRootKey = rootKeyFromOptions(payload);
      const isExternalRead = mediaRootKey === EXTERNAL_ROOT_KEY;
      let abs = resolveExternalAbsPath(mediaRootKey, rel);
      if (!abs) {
        if (isExternalRead) {
          return { ok: false, error: 'path-outside-workspace' };
        }
        if (!root) {
          return { ok: false, error: 'no-workspace' };
        }
        abs = resolveChannelTarget(folders, mediaRootKey, rel)?.abs ?? null;
      }
      if (!abs) {
        return { ok: false, error: 'path-outside-workspace' };
      }
      const mime = mediaMimeForPath(abs);
      if (!mime) {
        return { ok: false, error: 'unsupported-media' };
      }
      try {
        const stat = await fs.stat(abs);
        if (!stat.isFile()) {
          return { ok: false, error: 'not-a-file' };
        }
        const record = issueMediaToken({
          absPath: abs,
          mime,
          size: stat.size,
          winId: yunaWinId,
        });
        return {
          ok: true,
          token: record.token,
          mime: record.mime,
          size: record.size,
          expiresAt: record.expiresAt,
        };
      } catch {
        return { ok: false, error: 'not-found' };
      }
    }

    // info 读取文本文件（编辑器主路径，越界拒绝；可选 rootKey 指向参考项目）
    case 'fs:readFile': {
      const rel = asString(argAt(args, 0));
      const readRootKey = rootKeyFromOptions(argAt(args, 1));
      // info 外部文件（工作区外拖入编辑器）：rootKey=ext 时按绝对路径直读，
      // info 不经过工作区沙箱，也不要求已打开工作区（空窗口直接打开文件的场景）
      const isExternalRead = readRootKey === EXTERNAL_ROOT_KEY;
      let abs = resolveExternalAbsPath(readRootKey, rel);
      if (!abs) {
        // info 已声明外部语义却拿不到绝对路径：明确拒绝，不放行到工作区相对路径解析
        // info（否则会把仓外文件误读成工作区内的同名文件）
        if (isExternalRead) {
          return { ok: false, error: 'path-outside-workspace' };
        }
        if (!root) {
          return { ok: false, error: 'no-workspace' };
        }
        abs = resolveChannelTarget(folders, readRootKey, rel)?.abs ?? null;
      }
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
        // info 编码嗅探（readTextFileSyncWithMetadata）：非 UTF-8 文件返回实际编码，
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

    // info 文本预览（侧栏预览面板；与渲染端 SafeTextPreviewReadResult 契约一致，按 maxBytes 字节截断；可选 rootKey 指向参考项目）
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
      const target = resolveChannelTarget(folders, rootKeyFromOptions(options), rel);
      if (!target) {
        return { ok: false, error: 'path-outside-workspace' };
      }
      try {
        const buf = await fs.readFile(target.abs);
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

    // info 写文件（新建/覆盖；父目录自动创建；可选 rootKey 指向参考项目，受只读门禁约束）
    case 'fs:writeFile': {
      const rel = asString(argAt(args, 0));
      const content = asString(argAt(args, 1));
      const writeRootKey = rootKeyFromOptions(writeOptionsFromArgs(args));
      // info 外部文件（工作区外拖入编辑器）：rootKey=ext 时按绝对路径直写，
      // info 不经过工作区沙箱与参考项目只读门禁；无归属 folder，因此不参与工作区 LSP 文档同步
      const isExternalWrite = writeRootKey === EXTERNAL_ROOT_KEY;
      let abs = resolveExternalAbsPath(writeRootKey, rel);
      let targetFolder: YunaFolder | null = null;
      if (!abs) {
        // info 已声明外部语义却拿不到绝对路径：明确拒绝（同读取链路，防误写工作区内同名文件）
        if (isExternalWrite) {
          return { ok: false, error: 'path-outside-workspace' };
        }
        if (!root) {
          return { ok: false, error: 'no-workspace' };
        }
        const target = resolveChannelTarget(folders, writeRootKey, rel);
        if (!target) {
          return { ok: false, error: 'path-outside-workspace' };
        }
        const gateError = assertFolderWritable(target.folder);
        if (gateError) {
          return { ok: false, error: gateError };
        }
        abs = target.abs;
        targetFolder = target.folder;
      }
      try {
        await fs.mkdir(path.dirname(abs), { recursive: true });
        // info 写入编码（写前嗅探保留原编码）：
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
        // info 写盘后经内核 LSP 直写同步（fire-and-forget；worker 不可用时静默；外部文件不参与）
        if (targetFolder) {
          void getIdeToolWorkerClient()
            .lspSync(targetFolder.absPath, abs, content, 'workspace-fs-write', 'write', true)
            .catch(() => undefined);
        }
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }

    // info 重命名（同目录内；返回新相对路径供渲染层更新标签页；可选 rootKey 指向参考项目，受只读门禁约束）
    case 'fs:renameEntry': {
      const rel = asString(argAt(args, 0)).replace(/\\/g, '/');
      // info 根目录禁止重命名（越界兜底：渲染层漏网也不下发到 fs）
      if (rel === '') {
        return { ok: false, error: 'root-not-allowed' };
      }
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
      const target = resolveChannelTarget(folders, rootKeyFromOptions(writeOptionsFromArgs(args)), rel);
      if (!target) {
        return { ok: false, error: 'path-outside-workspace' };
      }
      const gateError = assertFolderWritable(target.folder);
      if (gateError) {
        return { ok: false, error: gateError };
      }
      const abs = target.abs;
      // info 根目录越界兜底：按解析后的绝对路径比较，覆盖 '.'、'./'、'a/..' 等归一化写法
      if (path.resolve(abs) === path.resolve(target.folder.absPath)) {
        return { ok: false, error: 'root-not-allowed' };
      }
      const parentDir = path.dirname(abs);
      const nextAbs = path.join(parentDir, nextName);
      if (!resolveInRoot(target.folder.absPath, path.relative(target.folder.absPath, nextAbs))) {
        return { ok: false, error: 'path-outside-workspace' };
      }
      // info 目标已存在显式拒绝（destination exists）：直接 rename 会静默覆盖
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

    // info 删除（文件/目录递归；越界拒绝；目标不存在显式报错；可选 rootKey 指向参考项目，受只读门禁约束）
    case 'fs:removeEntry': {
      const rel = asString(argAt(args, 0)).replace(/\\/g, '/');
      // info 根目录禁止删除（越界兜底）
      if (rel === '') {
        return { ok: false, error: 'root-not-allowed' };
      }
      if (!root) {
        return { ok: false, error: 'no-workspace' };
      }
      const target = resolveChannelTarget(folders, rootKeyFromOptions(writeOptionsFromArgs(args)), rel);
      if (!target) {
        return { ok: false, error: 'path-outside-workspace' };
      }
      const gateError = assertFolderWritable(target.folder);
      if (gateError) {
        return { ok: false, error: gateError };
      }
      const abs = target.abs;
      // info 根目录越界兜底：按解析后的绝对路径比较，覆盖 '.'、'./'、'a/..' 等归一化写法
      if (path.resolve(abs) === path.resolve(target.folder.absPath)) {
        return { ok: false, error: 'root-not-allowed' };
      }
      // info 存在性检查（not found 拒绝）：force 删除对不存在路径假成功会掩盖状态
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

    // info 移到回收站（shell.trashItem；与 VS Code moveFileToTrash 主删除语义一致；可选 rootKey，受只读门禁约束）
    case 'fs:trashEntry': {
      const rel = asString(argAt(args, 0)).replace(/\\/g, '/');
      // info 根目录禁止移入回收站（越界兜底）
      if (rel === '') {
        return { ok: false, error: 'root-not-allowed' };
      }
      if (!root) {
        return { ok: false, error: 'no-workspace' };
      }
      const target = resolveChannelTarget(folders, rootKeyFromOptions(writeOptionsFromArgs(args)), rel);
      if (!target) {
        return { ok: false, error: 'path-outside-workspace' };
      }
      const gateError = assertFolderWritable(target.folder);
      if (gateError) {
        return { ok: false, error: gateError };
      }
      // info 根目录越界兜底：按解析后的绝对路径比较，覆盖 '.'、'./'、'a/..' 等归一化写法
      if (path.resolve(target.abs) === path.resolve(target.folder.absPath)) {
        return { ok: false, error: 'root-not-allowed' };
      }
      if (!nodeFsExistsSync(target.abs)) {
        return { ok: false, error: 'not found' };
      }
      try {
        // info shell.trashItem 成功 resolve（Promise<void>），失败 reject——resolve 即视为成功
        await shell.trashItem(target.abs);
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }

    // info 创建条目（文件/目录；支持 `a/b/c` 多级路径一次创建；段级非法名校验；目标存在拒绝；受只读门禁约束）
    case 'fs:createEntry': {
      const relRaw = asString(argAt(args, 0)).replace(/\\/g, '/');
      const kind = asString(argAt(args, 1)) === 'dir' ? 'dir' : 'file';
      if (!root) {
        return { ok: false, error: 'no-workspace' };
      }
      // info 段级校验：拆段逐一校验（中间段同规则），空 rel 拒绝
      const segments = relRaw.split('/').filter((s) => s !== '');
      if (segments.length === 0) {
        return { ok: false, error: 'invalid-entry-name' };
      }
      for (const seg of segments) {
        const invalid = validateEntryName(seg);
        if (invalid) {
          return { ok: false, error: invalid };
        }
      }
      const cleanRel = segments.join('/');
      const target = resolveChannelTarget(folders, rootKeyFromOptions(writeOptionsFromArgs(args)), cleanRel);
      if (!target) {
        return { ok: false, error: 'path-outside-workspace' };
      }
      const gateError = assertFolderWritable(target.folder);
      if (gateError) {
        return { ok: false, error: gateError };
      }
      // info 目标已存在显式拒绝（与 VS Code 'already exists' 提示语义一致；中间路径允许已存在）
      if (nodeFsExistsSync(target.abs)) {
        return { ok: false, error: 'destination exists' };
      }
      try {
        if (kind === 'dir') {
          await fs.mkdir(target.abs, { recursive: true });
        } else {
          await fs.mkdir(path.dirname(target.abs), { recursive: true });
          await fs.writeFile(target.abs, '');
        }
        return { ok: true, rel: cleanRel };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }

    // info 复制条目（递归；同根内 src → destDir/nextName；目标存在拒绝；复制进自身子目录拒绝；受只读门禁约束）
    case 'fs:copyEntry': {
      const srcRel = asString(argAt(args, 0)).replace(/\\/g, '/');
      const destDirRel = asString(argAt(args, 1)).replace(/\\/g, '/');
      const nextName = asString(argAt(args, 2));
      if (!root) {
        return { ok: false, error: 'no-workspace' };
      }
      const invalidName = validateEntryName(nextName);
      if (invalidName) {
        return { ok: false, error: invalidName };
      }
      const src = resolveChannelTarget(folders, rootKeyFromOptions(writeOptionsFromArgs(args)), srcRel);
      if (!src) {
        return { ok: false, error: 'path-outside-workspace' };
      }
      const gateError = assertFolderWritable(src.folder);
      if (gateError) {
        return { ok: false, error: gateError };
      }
      if (!nodeFsExistsSync(src.abs)) {
        return { ok: false, error: 'not found' };
      }
      const destRel = destDirRel ? `${destDirRel}/${nextName}` : nextName;
      const dest = resolveChannelTarget(folders, rootKeyFromOptions(writeOptionsFromArgs(args)), destRel);
      if (!dest) {
        return { ok: false, error: 'path-outside-workspace' };
      }
      // info src === dest 或 dest 位于 src 内部（目录复制进自身）拒绝
      if (dest.abs === src.abs || dest.abs.startsWith(src.abs + path.sep)) {
        return { ok: false, error: 'invalid-copy-target' };
      }
      if (nodeFsExistsSync(dest.abs)) {
        return { ok: false, error: 'destination exists' };
      }
      try {
        await fs.cp(src.abs, dest.abs, { recursive: true, errorOnExist: true, force: false });
        return { ok: true, rel: destRel };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }

    // info 移动条目（同根内 rename；优先原子 rename，跨盘符降级 cp+rm；其余校验与 copyEntry 一致）
    case 'fs:moveEntry': {
      const srcRel = asString(argAt(args, 0)).replace(/\\/g, '/');
      const destDirRel = asString(argAt(args, 1)).replace(/\\/g, '/');
      const nextName = asString(argAt(args, 2));
      if (!root) {
        return { ok: false, error: 'no-workspace' };
      }
      const invalidName = validateEntryName(nextName);
      if (invalidName) {
        return { ok: false, error: invalidName };
      }
      const src = resolveChannelTarget(folders, rootKeyFromOptions(writeOptionsFromArgs(args)), srcRel);
      if (!src) {
        return { ok: false, error: 'path-outside-workspace' };
      }
      const gateError = assertFolderWritable(src.folder);
      if (gateError) {
        return { ok: false, error: gateError };
      }
      if (!nodeFsExistsSync(src.abs)) {
        return { ok: false, error: 'not found' };
      }
      const destRel = destDirRel ? `${destDirRel}/${nextName}` : nextName;
      const dest = resolveChannelTarget(folders, rootKeyFromOptions(writeOptionsFromArgs(args)), destRel);
      if (!dest) {
        return { ok: false, error: 'path-outside-workspace' };
      }
      if (dest.abs === src.abs || dest.abs.startsWith(src.abs + path.sep)) {
        return { ok: false, error: 'invalid-move-target' };
      }
      if (nodeFsExistsSync(dest.abs)) {
        return { ok: false, error: 'destination exists' };
      }
      try {
        try {
          await fs.rename(src.abs, dest.abs);
        } catch (err) {
          // info 跨盘符 EXDEV：rename 原子性不可用，降级复制后删除源
          const code = (err as NodeJS.ErrnoException)?.code;
          if (code !== 'EXDEV') {
            throw err;
          }
          await fs.cp(src.abs, dest.abs, { recursive: true, errorOnExist: true, force: false });
          await fs.rm(src.abs, { recursive: true, force: true });
        }
        return { ok: true, rel: destRel };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }

    // info 导入仓外条目（外部拖放）：绝对路径源 → 目标目录内复制，重名按增量命名避让；
    // info 目标目录受沙箱与参考根写门禁约束，源必须为仓外绝对路径且存在；
    // info 逐项独立成败（单项失败只进 skipped，不影响同批其余项），空源列表拒绝
    case 'fs:importEntries': {
      const payload = asRecord(argAt(args, 0));
      if (!root) {
        return { ok: false, error: 'no-workspace' };
      }
      const rawPaths = (Array.isArray(payload.absPaths) ? payload.absPaths : []).filter(
        (p): p is string => typeof p === 'string' && p.trim() !== '',
      );
      if (rawPaths.length === 0) {
        return { ok: false, error: 'invalid-import-payload' };
      }
      const destDirRel = asString(payload.destDirRel).replace(/\\/g, '/');
      const namingMode = importNamingModeOf(payload.incrementalNaming);
      // info 覆盖白名单：仅确认弹窗展示过的冲突条目名允许替换，其余仍走增量命名/跳过
      const overwriteNames = parseOverwriteNames(payload.overwriteNames);
      const dest = resolveChannelTarget(folders, rootKeyFromOptions(payload), destDirRel);
      if (!dest) {
        return { ok: false, error: 'path-outside-workspace' };
      }
      const gateError = assertFolderWritable(dest.folder);
      if (gateError) {
        return { ok: false, error: gateError };
      }
      try {
        const destStat = await fs.stat(dest.abs);
        if (!destStat.isDirectory()) {
          return { ok: false, error: 'not-a-directory' };
        }
      } catch {
        return { ok: false, error: 'path-not-found' };
      }
      const imported: Array<{ name: string; rel: string; isDir: boolean; overwritten?: boolean }> = [];
      const skipped: Array<{ name: string; reason: string }> = [];
      /**
       * 复制源到指定路径（调用方决定临时名或最终名）。
       * 大文件走分片复制并按百分比节流广播进度；普通条目保持「绝不静默覆盖」语义。
       */
      const copySourceTo = async (
        srcAbs: string,
        srcStat: Stats,
        copyAbs: string,
        displayName: string,
      ): Promise<void> => {
        if (srcStat.isFile() && srcStat.size >= LARGE_FILE_CHUNK_THRESHOLD) {
          // info 大文件走分片复制：断点续传 + 摘要校验，并按百分比节流广播进度
          const transferId = randomUUID();
          let lastBucket = -1;
          let lastPhase = '';
          await copyFileChunked(srcAbs, copyAbs, {
            onProgress: (progress) => {
              const bucket =
                progress.phase === 'verify' ? 100 : Math.floor(progress.percent / 10) * 10;
              if (progress.phase === lastPhase && bucket === lastBucket) {
                return;
              }
              lastPhase = progress.phase;
              lastBucket = bucket;
              pushWorkspaceTransferProgress({
                id: transferId,
                name: displayName,
                copiedBytes: progress.copiedBytes,
                totalBytes: progress.totalBytes,
                percent: progress.phase === 'verify' ? 99 : progress.percent,
                phase: progress.phase,
              });
            },
          });
          pushWorkspaceTransferProgress({
            id: transferId,
            name: displayName,
            copiedBytes: srcStat.size,
            totalBytes: srcStat.size,
            percent: 100,
            phase: 'done',
          });
          return;
        }
        // info force=false + errorOnExist=true：绝不静默覆盖同名条目（探测与落盘间存在竞态时以失败上报）
        await fs.cp(srcAbs, copyAbs, {
          recursive: srcStat.isDirectory(),
          errorOnExist: true,
          force: false,
        });
      };
      for (const rawAbs of rawPaths) {
        // info UNC 网络路径一律拒绝：不发起远端 IO，也不跨网络复制到工作区
        if (isUncNetworkPath(rawAbs.trim())) {
          const segs = rawAbs.trim().replace(/\\/g, '/').split('/').filter(Boolean);
          skipped.push({ name: segs[segs.length - 1] ?? rawAbs, reason: 'network-path' });
          continue;
        }
        const srcAbs = path.resolve(rawAbs);
        const name = path.basename(srcAbs);
        // info 条目名合法性：与仓内新建/复制同规则（非法字符/段尾点/..）
        const invalidName = validateEntryName(name);
        if (invalidName) {
          skipped.push({ name, reason: invalidName });
          continue;
        }
        let srcStat: Stats;
        try {
          srcStat = await fs.stat(srcAbs);
        } catch {
          skipped.push({ name, reason: 'path-not-found' });
          continue;
        }
        // info 源为目标目录自身或其祖先时拒绝：递归复制会写入自身（无效拷贝 / 无限膨胀）
        if (srcAbs === dest.abs || dest.abs.startsWith(srcAbs + path.sep)) {
          skipped.push({ name, reason: 'invalid-copy-target' });
          continue;
        }
        /** 是否允许覆盖该条目（需同时命中确认白名单） */
        const allowOverwrite = overwriteNames.has(name);
        // info 同路径导入禁止覆盖：目标即源本身，替换会先删源导致数据丢失
        if (
          allowOverwrite &&
          isSameResolvedPath(srcAbs, path.join(dest.abs, name))
        ) {
          skipped.push({ name, reason: 'same-path' });
          continue;
        }
        // info 白名单内保留原名；其余按增量命名策略挑选可用名（绝不删除既有条目）
        const finalName = allowOverwrite ? name : resolveAvailableEntryName(dest.abs, name, namingMode);
        if (!finalName) {
          skipped.push({ name, reason: namingMode === 'disabled' ? 'name-conflict' : 'name-unavailable' });
          continue;
        }
        try {
          const targetAbs = path.join(dest.abs, finalName);
          /** 是否实际替换了既有条目 */
          let replacedExisting = false;
          if (allowOverwrite) {
            // info 先复制到临时名，成功后原子替换目标；失败保留原目标
            const replaceResult = await copyEntryWithAtomicReplace({
              targetAbs,
              copyTo: (tempAbs) => copySourceTo(srcAbs, srcStat, tempAbs, finalName),
            });
            replacedExisting = replaceResult.replacedExisting;
          } else {
            await copySourceTo(srcAbs, srcStat, targetAbs, finalName);
          }
          imported.push({
            name: finalName,
            rel: destDirRel ? `${destDirRel}/${finalName}` : finalName,
            isDir: srcStat.isDirectory(),
            ...(replacedExisting ? { overwritten: true } : {}),
          });
        } catch (err) {
          skipped.push({ name, reason: err instanceof Error ? err.message : String(err) });
        }
      }
      return { ok: true, imported, skipped };
    }

    // info 文件监听集合同步（渲染层在 folders 变化时全量同步；watcher 模块防抖广播 workspaceFsChanged）
    case 'fs:watchSync': {
      const rawEntries = Array.isArray(argAt(args, 0)) ? (argAt(args, 0) as unknown[]) : [];
      const entries = rawEntries
        .map((raw) => {
          const rec = asRecord(raw);
          return {
            rootKey: asString(rec.rootKey),
            absPath: asString(rec.absPath),
            exists: typeof rec.exists === 'boolean' ? rec.exists : undefined,
          };
        })
        .filter((e) => e.rootKey && e.absPath);
      // info 携带窗口身份同步：按窗口登记业主（同一根被多窗口监听时取并集，后调用者不误关他人监听）
      syncWorkspaceWatchers(entries, yunaWinId || undefined);
      return { ok: true };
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
      const within = !(rel.startsWith('..') || path.isAbsolute(rel));
      // info editor surface 窗口跨项目语义：越界不拒绝，返回绝对路径由渲染层决策归属窗口
      if (hasWindowScope(yunaWinId)) {
        return {
          ok: true,
          within,
          ...(within ? { relPath: rel } : { absPath: path.resolve(picked) }),
        };
      }
      if (!within) {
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

    // info 提示词模板列表（.yuna/prompts/*.md 项目级+用户级；同名项目级优先；无工作区仅返回用户级）
    case 'workspace:listPromptTemplates': {
      const [templates, diskCommands] = await Promise.all([
        listPromptTemplates(root),
        listDiskCommands(root),
      ]);
      return { ok: true, templates, diskCommands };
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
        // info 多根工作区参考项目场景：绝对路径直通使用（渲染层已解析为参考根下绝对路径；
        // info 终端通道 resolveTerminalCwd 同语义对绝对路径直通）。相对路径维持主根沙箱解析不变。
        if (path.isAbsolute(relPath)) {
          targetPath = path.resolve(relPath);
        } else {
          const abs = resolveInRoot(root, relPath.replace(/\\/g, '/'));
          if (!abs) {
            return { ok: false, code: 'outside-workspace', error: 'path is outside workspace' };
          }
          targetPath = abs;
        }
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
        // info Trae 打开工作区：优先已安装 exe，回退 PATH 内 trae CLI
        if (tool === 'trae') {
          const traeInfo = getSoftwareInfo('trae');
          if (traeInfo?.exePath && nodeFsExistsSync(traeInfo.exePath)) {
            // info 启动失败显式上报（含空格安装路径曾被 cmd 分词截断导致静默失效）
            if (!(await spawnDetached(traeInfo.exePath, [targetPath ?? root], root))) {
              return { ok: false, code: 'launch-failed', error: `failed to spawn: ${traeInfo.exePath}` };
            }
            return { ok: true };
          }
          if (await commandExists('trae')) {
            const traeTarget = targetPath ?? root;
            const traeArg =
              targetPath && typeof revealLine === 'number' && revealLine > 0
                ? `${traeTarget}:${Math.floor(revealLine)}`
                : traeTarget;
            if (!(await spawnDetached('trae', ['-n', traeArg], root))) {
              return { ok: false, code: 'launch-failed', error: 'failed to spawn trae cli' };
            }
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
        if (!(await spawnDetached(command, ['-n', targetArg], root))) {
          return { ok: false, code: 'launch-failed', error: `failed to spawn: ${command}` };
        }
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
    // info 支持 transcript 等应用自身数据文件（位于 workspace 之外；shellHandlers 语义））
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
      // info 跨根搜索：主根 + 参考根全部参与（folders 为空 ⇔ 未挂载），无 query 直接空命中
      if (!query || folders.length === 0) {
        return { ok: true, hits: [] };
      }
      // info 逐根 await 顺序执行避免 LSP 并发压力；单根失败跳过不阻塞其他根
      const hits: Array<{ name: string; path: string; line: number; kind: string; highlights: HighlightRange[] }> = [];
      const seen = new Set<string>();
      for (const folder of folders) {
        if (hits.length >= MAX_SYMBOL_HITS) {
          break;
        }
        // info 策略：正则行扫描（栈 A 符号搜索退役后统一走文本扫描；覆盖全部语言）
        let rootHits: Array<{ name: string; path: string; line: number; kind: string; highlights: HighlightRange[] }> = [];
        {
          const regexHits = await searchSymbolsInWorkspace(
            folder.absPath,
            query,
            MAX_SYMBOL_HITS - hits.length,
          );
          rootHits = regexHits.map((it) => ({ ...it, highlights: highlightSubstringMatches(it.name, query) }));
        }
        // info 合并去重（键=path:name），跨根重复符号只保留首个命中
        for (const hit of rootHits) {
          if (hits.length >= MAX_SYMBOL_HITS) {
            break;
          }
          const key = `${hit.path}:${hit.name}`;
          if (!seen.has(key)) {
            hits.push(hit);
            seen.add(key);
          }
        }
      }
      return { ok: true, hits };
    }

    // info LSP 诊断查询（agent 工具与问题面板数据源；栈 B 通用 LSP 承接；可选 rootKey 指向参考项目）
    case 'workspace:lsp:diagnostics': {
      const relPath = asString(argAt(args, 0));
      const lspRoot = resolveLspQueryRoot(folders, root, asString(argAt(args, 1)));
      if (!lspRoot || !relPath) {
        return { ok: false, error: 'invalid-lsp-payload' };
      }
      try {
        const genericService = getGenericLspService();
        const filePath = resolveInRoot(lspRoot.absPath, relPath);
        if (!filePath) {
          return { ok: false, error: 'path-outside-workspace' };
        }
        const diagnostics = toLegacyDiagnostics(genericService.getDiagnostics(filePath));
        return { ok: true, diagnostics, rootKey: lspRoot.rootKey };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    }

    // info LSP 跳转定义（栈 B 通用 LSP 承接；响应回显归属 rootKey 供渲染层打开目标 tab）
    case 'workspace:lsp:definition': {
      const relPath = asString(argAt(args, 0));
      const line = Number(argAt(args, 1)) || 1;
      const character = Number(argAt(args, 2)) || 1;
      const lspRoot = resolveLspQueryRoot(folders, root, asString(argAt(args, 3)));
      if (!lspRoot || !relPath) {
        return { ok: false, error: 'invalid-lsp-payload' };
      }
      try {
        const genericService = getGenericLspService();
        const filePath = resolveInRoot(lspRoot.absPath, relPath);
        if (!filePath) {
          return { ok: false, error: 'path-outside-workspace' };
        }
        const result = await genericService.query({
          workspaceRoot: lspRoot.absPath,
          filePath,
          kind: 'definition',
          line,
          character,
        });
        const locations = toLegacyLocations(result, lspRoot.absPath, filePath);
        return { ok: true, locations, rootKey: lspRoot.rootKey };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    }

    // info LSP 悬停提示（栈 B 通用 LSP 承接；可选 rootKey 指向参考项目）
    case 'workspace:lsp:hover': {
      const relPath = asString(argAt(args, 0));
      const line = Number(argAt(args, 1)) || 1;
      const character = Number(argAt(args, 2)) || 1;
      const lspRoot = resolveLspQueryRoot(folders, root, asString(argAt(args, 3)));
      if (!lspRoot || !relPath) {
        return { ok: false, error: 'invalid-lsp-payload' };
      }
      try {
        const genericService = getGenericLspService();
        const filePath = resolveInRoot(lspRoot.absPath, relPath);
        if (!filePath) {
          return { ok: false, error: 'path-outside-workspace' };
        }
        const result = await genericService.query({
          workspaceRoot: lspRoot.absPath,
          filePath,
          kind: 'hover',
          line,
          character,
        });
        return { ok: true, hover: toLegacyHover(result) };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    }

    // info LSP 文件内符号（面包屑符号段数据源；可选 rootKey 指向参考项目）
    case 'workspace:lsp:documentSymbol': {
      const relPath = asString(argAt(args, 0));
      const lspRoot = resolveLspQueryRoot(folders, root, asString(argAt(args, 1)));
      if (!lspRoot || !relPath) {
        return { ok: false, error: 'invalid-lsp-payload' };
      }
      try {
        const genericService = getGenericLspService();
        const filePath = resolveInRoot(lspRoot.absPath, relPath);
        if (!filePath) {
          return { ok: false, error: 'path-outside-workspace' };
        }
        const result = await genericService.query({
          workspaceRoot: lspRoot.absPath,
          filePath,
          kind: 'documentSymbol',
          line: 1,
          character: 1,
        });
        return {
          ok: true,
          items: toLegacyDocumentSymbols(result),
          rootKey: lspRoot.rootKey,
        };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    }

    // info 通用 LSP 单入口：下载型语言服务器的文档同步与语义查询（渲染层 provider 数据源）
    case 'workspace:lsp:generic': {
      const lspPayload = asRecord(argAt(args, 0)) as GenericLspPayload;
      const lspRoot = resolveLspQueryRoot(folders, root, asString(lspPayload.rootKey));
      if (!lspRoot) {
        return { ok: false, error: 'no-workspace' };
      }
      try {
        return await runGenericLspAction(lspPayload, lspRoot.absPath, getGenericLspService());
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    }

    // info 语言服务器管理：状态查询 / 安装 / 卸载 / 启停（设置面板数据源）
    case 'workspace:lsp:manage': {
      const managePayload = asRecord(argAt(args, 0));
      const op = asString(managePayload.op);
      const serverId = asString(managePayload.id) as LspServerId;
      // info 入口白名单：消费 serverId 的动作必须命中注册表，杜绝越界形态透传到文件系统删除链路
      if ((op === 'install' || op === 'uninstall' || op === 'setServerEnabled') &&
        !LSP_SERVER_REGISTRY.some((entry) => entry.id === serverId)) {
        return { ok: false, error: 'unknown-server' };
      }
      try {
        switch (op) {
          case 'status':
            return { ok: true, ...(await getLspStatus()) };
          case 'install':
            return startLspInstall(serverId);
          case 'uninstall':
            return await removeLspServer(serverId);
          case 'setEnabled':
            return await setLanguageSupportEnabled(managePayload.enabled === true);
          case 'setWorkspaceBridge':
            return await setWorkspaceBridge(managePayload.enabled === true);
          case 'setServerEnabled':
            return await setLspServerEnabled(serverId, managePayload.enabled === true);
          default:
            return { ok: false, error: 'invalid-action' };
        }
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

    // info 诊断目录选择（前缀快照/wire 落盘；复用同一原生对话框，路径由渲染端持久化）
    case 'prefixDump:pickDirectory': {
      const picked = await pickDirectory(yunaWinId);
      if (!picked.ok || !picked.path) {
        return { ok: false, canceled: picked.canceled === true };
      }
      return { ok: true, path: picked.path };
    }

    // info 诊断状态查询（开关/目录/快照份数/占用字节；面板展示与「打开文件夹」按钮数据源）
    case 'prefixDump:getStatus': {
      const setting = readIdePrefixDumpSettingForRpc();
      const dir = setting.dir.trim();
      const stats = dir ? collectPrefixDumpStats(dir) : { files: 0, bytes: 0, threads: 0 };
      return {
        ok: true,
        enabled: setting.enabled,
        dir,
        ...stats,
      };
    }

    // info 清空诊断记录（删除目录内容保留目录本身；返回释放的文件数）
    case 'prefixDump:clear': {
      const setting = readIdePrefixDumpSettingForRpc();
      const dir = setting.dir.trim();
      if (!dir) {
        return { ok: false, error: 'no-dir' };
      }
      const cleared = clearPrefixDumpDir(dir);
      return { ok: true, cleared };
    }

    default:
      return { ok: false, error: `unknown-ide-workspace-action: ${action}` };
  }
}
