/**
 * 外部会话导入服务
 *
 * 口径：
 * - 外部目录只做只读读取，写入仅落在本地会话根；
 * - 导入时写入完整转换条目与面包屑，不复用外部文件内容作为可执行输入；
 * - 来源路径必须位于配置根内，越界直接拒绝。
 */

import * as fs from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';

import { writeSessionFile } from './sessionJsonlCore';
import { sessionFilePath } from './sessionStoreCore';
import {
  appendForeignBreadcrumb,
  countForeignMessages,
  parseForeignSession,
} from './foreignSessionImportCore';
import { assertForeignPathInside, readClaudeSidecarTitle } from './foreignSessionDiscoveryService';
import { agyConversationId, defaultAgyRoot } from './foreignSessionAgyDiscoveryCore';
import { readTranscriptText } from './foreignSessionZstdCore';
import { foreignPreview } from './foreignSessionRecordCore';
import {
  ForeignSessionError,
  type ForeignImportBreadcrumb,
  type ForeignImportResult,
  type ForeignSessionSource,
} from './foreignSessionTypes';

/** 导入入参 */
export interface ImportForeignSessionInput {
  /** 来源 */
  source: ForeignSessionSource;
  /** 来源会话文件绝对路径 */
  sourcePath: string;
  /** 本地工作区键 */
  workspaceKey: string;
  /** Claude 数据根 */
  claudeRoot: string;
  /** Codex 数据根 */
  codexRoot: string;
  /** Antigravity 应用数据根（可选，缺省取默认位置） */
  agyRoot?: string;
  /** 本地会话存储根 */
  sessionRoot: string;
  /** 标题覆盖 */
  title?: string;
  /** 新线程 id（缺省生成） */
  threadId?: string;
  /** 时间基准注入 */
  now?: number;
}

/** 单文件导入上限（32 MiB） */
const MAX_FOREIGN_BYTES = 32 * 1024 * 1024;

/** 来源显示名 */
const SOURCE_NAMES: Readonly<Record<ForeignSessionSource, string>> = {
  claude: 'Claude',
  codex: 'Codex',
  agy: 'Antigravity',
};

/** 选择来源数据根 */
function sourceRoot(input: ImportForeignSessionInput): string {
  if (input.source === 'claude') {
    return input.claudeRoot;
  }
  return input.source === 'codex' ? input.codexRoot : input.agyRoot ?? defaultAgyRoot();
}

/** 读取 agy 转录：目录按文件名顺序拼接，文件直接读取（.zst 解压） */
async function readAgyTranscript(sourcePath: string): Promise<string> {
  const stat = await fs.stat(sourcePath);
  if (!stat.isDirectory()) {
    return readTranscriptText(sourcePath);
  }
  const names = (await fs.readdir(sourcePath)).filter((name) => name.endsWith('.jsonl')).sort();
  const parts = await Promise.all(names.map((name) => fs.readFile(path.join(sourcePath, name), 'utf8')));
  return parts.join('\n');
}

/** 生成不冲突的本地线程 id */
async function resolveThreadId(input: ImportForeignSessionInput, sessionRoot: string): Promise<string> {
  const base = (input.threadId ?? `foreign-${input.source}-${Date.now()}-${randomUUID().slice(0, 6)}`)
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/^-+|-+$/g, '');
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const candidate = attempt === 0 ? base : `${base}-${attempt + 1}`;
    const file = sessionFilePath({ root: sessionRoot, workspaceKey: input.workspaceKey, threadId: candidate });
    const exists = await fs.access(file).then(() => true, () => false);
    if (!exists) {
      return candidate;
    }
  }
  throw new ForeignSessionError('LOCAL_WRITE_FAILED', '无法分配本地会话文件名');
}

/**
 * 导入外部会话到本地会话根
 *
 * @param input 导入入参
 * @returns 本地导入结果
 */
export async function importForeignSession(input: ImportForeignSessionInput): Promise<ForeignImportResult> {
  if (input.source !== 'claude' && input.source !== 'codex' && input.source !== 'agy') {
    throw new ForeignSessionError('UNKNOWN_SOURCE', `不支持的来源：${String(input.source)}`);
  }
  const root = sourceRoot(input);
  const resolvedSource = assertForeignPathInside(root, input.sourcePath);
  const [realRoot, realSource] = await Promise.all([
    fs.realpath(root).catch(() => path.resolve(root)),
    fs.realpath(resolvedSource).catch(() => resolvedSource),
  ]);
  const readPath = assertForeignPathInside(realRoot, realSource);
  let text: string;
  try {
    const stat = await fs.stat(readPath);
    if (stat.isFile() && stat.size > MAX_FOREIGN_BYTES) {
      throw new ForeignSessionError('READ_FAILED', `外部会话文件过大：${stat.size} 字节`);
    }
    text = input.source === 'agy' ? await readAgyTranscript(readPath) : await readTranscriptText(readPath);
  } catch (error) {
    if (error instanceof ForeignSessionError) {
      throw error;
    }
    throw new ForeignSessionError('READ_FAILED', `外部会话读取失败：${resolvedSource}`);
  }
  const sourceId =
    input.source === 'agy'
      ? agyConversationId(resolvedSource)
      : path.basename(resolvedSource).replace(/\.jsonl(\.zst)?$/, '');
  const explicitTitle = foreignPreview(input.title);
  const sidecarTitle =
    input.source === 'claude' ? await readClaudeSidecarTitle(resolvedSource, sourceId) : undefined;
  const compact = input.source === 'agy' && path.basename(resolvedSource) === 'transcript.jsonl';
  const parsed = parseForeignSession({
    source: input.source,
    text,
    sourceId,
    compact,
    ...(explicitTitle ? { title: explicitTitle } : sidecarTitle ? { title: sidecarTitle } : {}),
  });
  const sessionRoot = path.resolve(input.sessionRoot);
  const threadId = await resolveThreadId(input, sessionRoot);
  const importedAt = input.now ?? Date.now();
  const title =
    explicitTitle ?? sidecarTitle ?? parsed.title ?? `${SOURCE_NAMES[input.source]} 导入会话`;
  const breadcrumb: ForeignImportBreadcrumb = {
    type: 'foreign_session_import',
    source: input.source,
    sourceId: parsed.sourceId,
    sourcePath: resolvedSource,
    ...(parsed.cwd ? { sourceCwd: parsed.cwd } : {}),
    importedAt,
  };
  const entries = appendForeignBreadcrumb({ entries: parsed.entries, breadcrumb, importedAt });
  const filePath = assertForeignPathInside(
    sessionRoot,
    sessionFilePath({ root: sessionRoot, workspaceKey: input.workspaceKey, threadId }),
  );
  try {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await writeSessionFile(
      filePath,
      { threadId, workspaceKey: input.workspaceKey, title, createdAt: importedAt },
      entries,
    );
  } catch {
    throw new ForeignSessionError('LOCAL_WRITE_FAILED', `本地会话写入失败：${filePath}`);
  }
  return {
    threadId,
    filePath,
    title,
    messageCount: countForeignMessages(entries),
    skipped: parsed.skipped,
    breadcrumb,
  };
}
