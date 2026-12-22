/**
 * prefixDumpCore — 请求前缀快照落盘纯核心（缓存漂移诊断）。
 *
 * 目的：把每次发往模型的请求参数（tools/system/messages/请求级配置）按线上形态落盘，
 * 供离线逐字节比对，定位前缀缓存失效的字节级来源。默认关闭——仅当
 * `YUNA_PREFIX_DUMP_DIR` 指向有效目录时启用；未启用时全部调用零成本直通。
 *
 * 约束：
 * - 快照保序（tools 用 Object.keys 原序，绝不排序后落盘——顺序本身是缓存字节的一部分）
 * - 剥离函数字段（AI SDK Tool 的 execute 等不可序列化且非缓存键）
 * - 容量护栏：单文件超限跳过、每线程轮转保留、写失败静默
 */

import { mkdir, readdir, readFile, rm, appendFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
// info 快照落盘前脱敏：识别厂商标识前缀的凭据形态，避免诊断文件泄露密钥
import { redactCredentials } from '../../core/credentialPatternsCore';

/** 快照 JSON 体积上限（字节）：超限跳过落盘（极端巨型上下文防护） */
export const PREFIX_DUMP_MAX_FILE_BYTES = 20 * 1024 * 1024;

/** 每线程保留的快照数量上限：超出后从最旧开始轮转删除 */
export const PREFIX_DUMP_KEEP_PER_THREAD = 50;

/** 环境变量名（指向 dump 根目录；未设置/空串 = 关闭） */
export const PREFIX_DUMP_DIR_ENV = 'YUNA_PREFIX_DUMP_DIR';

/**
 * 诊断设置读取源（生产 UI 开关的数据源；返回 null 表示读取失败按关闭处理）。
 * 默认实现从 IDE 设置存储读 `diagnostics.prefixDump` 域；测试可注入。
 * 环境变量（YUNA_PREFIX_DUMP_DIR）优先于设置——开发期免配置。
 */
type PrefixDumpSettingReader = () => { enabled: boolean; dir: string } | null;
let settingReader: PrefixDumpSettingReader | null = null;

/** 注入诊断设置读取源（设置存储层在模块加载时接线；传 null 恢复默认） */
export function overridePrefixDumpSettingReader(reader: PrefixDumpSettingReader | null): void {
  settingReader = reader;
}

/** 解析当前生效配置：env 优先 → 设置 → 关闭 */
function resolveEffectiveConfig(): { enabled: boolean; dir: string } {
  const envDir = process.env[PREFIX_DUMP_DIR_ENV];
  if (envDir) {
    return { enabled: true, dir: envDir };
  }
  const fromSettings = settingReader?.();
  if (fromSettings) {
    return fromSettings;
  }
  return { enabled: false, dir: '' };
}

/** 请求级可序列化字段白名单（缓存键相关；剔除 model 实例/函数/abortSignal/apiKey 类） */
const SERIALIZABLE_PARAM_KEYS = [
  'temperature',
  'topP',
  'topK',
  'frequencyPenalty',
  'presencePenalty',
  'seed',
  'maxOutputTokens',
  'maxRetries',
  'providerOptions',
  'stopSequences',
] as const;

/** 请求快照 meta（线程/轮次/模型上下文） */
export interface PrefixDumpMeta {
  threadId: string;
  seq: number;
  label: string;
  modelId: string;
  apiProtocol?: string;
  ts: number;
}

/** 请求快照（待落盘形态） */
export interface RequestSnapshot {
  meta: PrefixDumpMeta;
  /** hash 摘要（快速扫描用；JSON 首键） */
  hashes: {
    tools: string;
    system: string;
    msgs: string[];
  };
  /** 工具快照：order = 线上原序；items 按序排列（剥离函数） */
  tools: {
    order: string[];
    items: Array<{ name: string; description?: unknown; inputSchema?: unknown }>;
  };
  /** 最终 system 字符串（cacheHead + dynamicTail 拼接后形态） */
  system: string;
  /** messages 原序原样（含结构化 content） */
  messages: unknown[];
  /** 请求级可序列化参数 */
  params: Record<string, unknown>;
}

/** 短 hash（sha1 前 10 位；段级快速对照用） */
export function shortHash(input: string): string {
  return createHash('sha1').update(input).digest('hex').slice(0, 10);
}

/**
 * 对象递归键排序后稳定序列化（canonical JSON）：
 * 与 JS 对象键序无关的内容指纹，跨轮/跨进程可比
 */
export function stableStringify(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((v) => stableStringify(v)).join(',')}]`;
  }
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => `${k}:${stableStringify(v)}`);
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

/** 是否启用前缀快照（env 优先，其次设置 UI 开关；均未配置 = 关闭） */
export function isPrefixDumpEnabled(): boolean {
  return resolveEffectiveConfig().enabled;
}

/** 解析 dump 根目录（相对路径按 cwd 解析） */
export function resolvePrefixDumpDir(): string {
  return resolveEffectiveConfig().dir;
}

/** 从 AI SDK ToolSet 构建工具快照（保序、剥函数、附整体 hash） */
export function buildToolSnapshot(tools: Record<string, unknown>): RequestSnapshot['tools'] {
  const order = Object.keys(tools);
  const items = order.map((name) => {
    const tool = tools[name] as
      | { description?: unknown; inputSchema?: unknown; parameters?: unknown }
      | undefined;
    return {
      name,
      ...(tool?.description !== undefined ? { description: tool.description } : {}),
      ...(tool
        ? { inputSchema: (tool.inputSchema ?? tool.parameters) ?? null }
        : {}),
    };
  });
  return {
    order,
    items,
  };
}

/** 从流参数构建请求快照（core 入口；params 白名单摘取，函数与实例自动剥离） */
export function buildRequestSnapshot(input: {
  meta: PrefixDumpMeta;
  tools: Record<string, unknown>;
  system: string;
  messages: unknown[];
  params: Record<string, unknown>;
}): RequestSnapshot {
  const toolSnapshot = buildToolSnapshot(input.tools);
  const params: Record<string, unknown> = {};
  for (const key of SERIALIZABLE_PARAM_KEYS) {
    if (input.params[key] !== undefined) {
      params[key] = input.params[key];
    }
  }
  const toolsFingerprint = stableStringify(toolSnapshot.items);
  const msgsHashes = input.messages.map((m) =>
    shortHash(stableStringify({ r: (m as { role?: unknown }).role ?? null, c: (m as { content?: unknown }).content ?? null })),
  );
  return {
    meta: { ...input.meta },
    hashes: {
      tools: shortHash(toolsFingerprint),
      system: shortHash(input.system),
      msgs: msgsHashes,
    },
    tools: toolSnapshot,
    system: input.system,
    messages: input.messages,
    params,
  };
}

/** 单线程目录内的快照文件名（seq 三位序号 + label + 时间戳） */
export function snapshotFileName(meta: PrefixDumpMeta): string {
  const seq = String(meta.seq).padStart(3, '0');
  const ts = new Date(meta.ts).toISOString().replace(/[:.]/g, '-');
  return `${seq}-${ts}-${meta.label}.json`;
}

/** 单线程目录内 index.log 的一行摘要（grep 友好） */
export function indexLogLine(snapshot: RequestSnapshot): string {
  const toolsOrderStable = stableStringify(snapshot.tools.order);
  const toolsOrderHash = shortHash(toolsOrderStable);
  return (
    `seq=${snapshot.meta.seq} ts=${new Date(snapshot.meta.ts).toISOString()} label=${snapshot.meta.label}` +
    ` model=${snapshot.meta.modelId} toolsHash=${snapshot.hashes.tools} toolsOrder=${toolsOrderHash}` +
    ` sysHash=${snapshot.hashes.system} msgs=${snapshot.messages.length} msgsHash=${snapshot.hashes.msgs.join('|')}`
  );
}

/** 由 index.log 摘要行反推对应快照文件名（无法解析返回 null） */
export function snapshotFileNameFromIndexLine(line: string): string | null {
  const match = /^seq=(\d+) ts=(\S+) label=(.*) model=/.exec(line);
  if (!match) {
    return null;
  }
  const seq = String(Number(match[1])).padStart(3, '0');
  const ts = match[2].replace(/[:.]/g, '-');
  return `${seq}-${ts}-${match[3]}.json`;
}

/**
 * 用仍然存在的快照文件名集合裁剪 index.log（去掉已轮转删除快照的摘要行）。
 * 无法解析的旧格式行原样保留，避免误删诊断信息。
 * @param content index.log 原文
 * @param existingFiles 目录内仍存在的文件名集合
 * @returns 裁剪后的 index.log 文本
 */
export function pruneIndexLogContent(content: string, existingFiles: ReadonlySet<string>): string {
  const kept: string[] = [];
  for (const line of content.split('\n')) {
    if (!line.trim()) {
      continue;
    }
    const fileName = snapshotFileNameFromIndexLine(line);
    if (fileName === null || existingFiles.has(fileName)) {
      kept.push(line);
    }
  }
  return kept.length > 0 ? `${kept.join('\n')}\n` : '';
}

/** 写入一个请求快照（含 index.log 追加 + 轮转清理）；失败静默（诊断设施不阻塞对话） */
export async function writeRequestDump(snapshot: RequestSnapshot): Promise<void> {
  const root = resolvePrefixDumpDir();
  if (!root) {
    return;
  }
  const threadDir = path.join(root, snapshot.meta.threadId);
  // info 序列化后统一脱敏再落盘（保留形态名与位置，便于审计）
  const payload = redactCredentials(JSON.stringify(snapshot, null, 2)).text;
  if (Buffer.byteLength(payload, 'utf8') > PREFIX_DUMP_MAX_FILE_BYTES) {
    return;
  }
  // info 同线程目录写入串行化：追加索引与轮转裁剪索引必须原子衔接，避免并发写把行写丢或把已删行写回
  await enqueueThreadDumpWrite(threadDir, async () => {
    try {
      await mkdir(threadDir, { recursive: true });
      const file = path.join(threadDir, snapshotFileName(snapshot.meta));
      await writeFileUtf8(file, payload);
      await appendFile(path.join(threadDir, 'index.log'), `${indexLogLine(snapshot)}\n`, 'utf8');
      await rotateOldDumps(threadDir);
    } catch {
      // 诊断落盘失败静默：不影响对话主链路
    }
  });
}

/** 线程目录写入队列（同目录串行、不同目录并行） */
const threadDumpWriteQueues = new Map<string, Promise<void>>();

/**
 * 把一次快照写入排入同线程目录的串行队列。
 * @param threadDir 线程快照目录
 * @param task 写入任务
 */
async function enqueueThreadDumpWrite(threadDir: string, task: () => Promise<void>): Promise<void> {
  const previous = threadDumpWriteQueues.get(threadDir) ?? Promise.resolve();
  const run = previous.then(task, task).then(
    () => undefined,
    () => undefined,
  );
  threadDumpWriteQueues.set(threadDir, run);
  await run;
  if (threadDumpWriteQueues.get(threadDir) === run) {
    threadDumpWriteQueues.delete(threadDir);
  }
}

/** UTF-8 写文件薄封装 */
async function writeFileUtf8(file: string, content: string): Promise<void> {
  await writeFile(file, content, 'utf8');
}

/**
 * 轮转：每线程目录只保留最近 N 份快照（按文件名 seq 排序，删除最旧），
 * 并同步裁剪 index.log，仅保留仍存在的快照摘要行。
 */
export async function rotateOldDumps(threadDir: string): Promise<void> {
  let entries: string[];
  try {
    entries = await readdir(threadDir);
  } catch {
    return;
  }
  const dumps = entries.filter((name) => name.endsWith('.json')).sort();
  const excess = dumps.length - PREFIX_DUMP_KEEP_PER_THREAD;
  for (let i = 0; i < excess; i += 1) {
    try {
      await rm(path.join(threadDir, dumps[i]), { force: true });
    } catch {
      // 轮转失败静默
    }
  }
  // info 删除后以实际仍存在的快照文件为准裁剪索引（删除失败的文件其索引行也保留）
  let remaining: string[];
  try {
    remaining = (await readdir(threadDir)).filter((name) => name.endsWith('.json'));
  } catch {
    return;
  }
  try {
    const indexFile = path.join(threadDir, 'index.log');
    const content = await readFile(indexFile, 'utf8');
    const next = pruneIndexLogContent(content, new Set(remaining));
    if (next !== content) {
      await writeFile(indexFile, next, 'utf8');
    }
  } catch {
    // 索引裁剪失败静默（诊断设施不阻塞对话）
  }
}

/** 读取一个快照文件（diff 脚本与测试共用；解析失败返回 null） */
export async function readSnapshotFile(file: string): Promise<RequestSnapshot | null> {
  try {
    const raw = await readFile(file, 'utf8');
    return JSON.parse(raw) as RequestSnapshot;
  } catch {
    return null;
  }
}

/** wire 层请求落盘记录（真实 HTTP body 字节证明） */
export interface WireDump {
  label: string;
  url: string;
  attempt: number;
  bodyHash: string;
  bodyLen: number;
  /** 完整 body 字符串（diff 用；Uint8Array 已按 utf8 解码） */
  body: string;
  ts: number;
}

/** wire 目录名（dump 根下独立子目录，与线程快照区分） */
export const WIRE_DUMP_SUBDIR = 'wire';

/** 文件名安全化（model/label 中的路径非法字符替换） */
function sanitizeFileNamePart(input: string): string {
  return input.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 60);
}

/**
 * 落盘一次真实 HTTP 请求体（Phase 2：provider fetch 层字节证明）。
 * 与线程快照同开关（YUNA_PREFIX_DUMP_DIR）；写 `<root>/wire/<label>/<attempt>-<hash>.json`
 * 附 index.log 摘要行。fire-and-forget，失败静默。
 */
export async function dumpWireRequest(input: {
  label: string;
  url: string;
  attempt: number;
  body: string | Uint8Array | undefined;
}): Promise<void> {
  const root = resolvePrefixDumpDir();
  if (!root) {
    return;
  }
  try {
    const bodyStr =
      typeof input.body === 'string'
        ? input.body
        : input.body
          ? new TextDecoder().decode(input.body)
          : '';
    const bodyHash = shortHash(bodyStr);
    const wireDump: WireDump = {
      label: sanitizeFileNamePart(input.label),
      url: input.url,
      attempt: input.attempt,
      bodyHash,
      bodyLen: Buffer.byteLength(bodyStr, 'utf8'),
      body: bodyStr,
      ts: Date.now(),
    };
    const labelDir = path.join(root, WIRE_DUMP_SUBDIR, wireDump.label);
    await mkdir(labelDir, { recursive: true });
    const file = path.join(
      labelDir,
      `${String(input.attempt).padStart(2, '0')}-${new Date(wireDump.ts).toISOString().replace(/[:.]/g, '-')}-${bodyHash}.json`,
    );
    await writeFileUtf8(file, JSON.stringify(wireDump, null, 2));
    await appendFile(
      path.join(labelDir, 'index.log'),
      `ts=${new Date(wireDump.ts).toISOString()} attempt=${wireDump.attempt} bodyHash=${bodyHash} len=${wireDump.bodyLen} url=${input.url}\n`,
      'utf8',
    );
  } catch {
    // 诊断落盘失败静默
  }
}
