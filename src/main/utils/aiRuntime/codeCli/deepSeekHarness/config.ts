// info DeepSeek Harness（DSH）配置写盘：~/.dsh/settings.yaml + .credentials.yaml
// info 快照回滚、route 所有权保护、direct 身份派生与端点解析

import crypto from 'node:crypto';
import type { FileHandle } from 'node:fs/promises';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  parseDocument,
  isMap,
  isSeq,
  type Document,
  type YAMLError,
} from 'yaml';
import type { DeepSeekHarnessAgentPreset } from '../../../../../shared/types/codeCli';

// info DSH 启动模式（direct：直连供应商端点；gateway：经由本地 API 网关转发）
export type DeepSeekHarnessMode = 'direct' | 'gateway';

// info DSH 兼容协议（映射到 settings.yaml 的 api 字段与凭据环境变量约定）
export type DeepSeekHarnessProtocol =
  'anthropic-messages' | 'openai-responses' | 'openai-completions';

// info 投影到 settings.yaml 的极简模型信息（yuan 无完整模型目录元数据，仅写 id/name）
export interface DeepSeekHarnessModelProjection {
  id: string;
  name?: string;
}

// info 配置投影（settings.yaml 与 credentials.yaml 写盘的事实源）
export interface DeepSeekHarnessProjection {
  route: string;
  credentialRef: string;
  credentialValue: string;
  displayName: string;
  protocol: DeepSeekHarnessProtocol;
  baseUrl: string;
  model: DeepSeekHarnessModelProjection;
  modelId: string;
  agentPreset: DeepSeekHarnessAgentPreset;
}

// info 写盘前的文件快照（用于失败/取消时回滚）
interface FileSnapshot {
  filePath: string;
  content?: string;
}

// info 写盘凭证（回滚时校验磁盘内容是否仍为本事务写入，避免覆盖并发修改）
export interface DeepSeekHarnessConfigReceipt {
  credentials: FileSnapshot & { written: string };
  settings: FileSnapshot & { written: string };
}

// info 持有的文件锁句柄
interface HeldLock {
  lockPath: string;
  handle: FileHandle;
}

// info 锁所有者元数据（孤儿锁回收依据）
interface LockOwner {
  version: 1;
  pid: number;
  token: string;
}

const SETTINGS_FILE = 'settings.yaml';
const CREDENTIALS_FILE = '.credentials.yaml';
const FILE_MODE = 0o600;
// info 受管凭据顶层 key 模式（识别并清理旧版污染的顶层条目，对齐 DSH 0.1.1 格式）
const MANAGED_CREDENTIAL_REF_RE =
  /^YUAN_CODEMATE_(?:[A-F0-9]{12}|GATEWAY)_API_KEY$/i;
const LOCK_TIMEOUT_MS = 2000;
const LOCK_INITIAL_DELAY_MS = 20;
const LOCK_MAX_DELAY_MS = 200;

// info DSH home 层 patch 文件名（dsh web 每次启动作为 home patch 注入 host composition）
const HOME_PATCH_FILE = 'cordis.patch.yml';
// info code-runtime 条目 id 与插件（提供 ctx.codeRuntime 服务，PTC/code 预设依赖）
const CODE_RUNTIME_ENTRY_ID = 'code-runtime';
const CODE_RUNTIME_SPECIFIER = '@deepseek-ai/dsh-code-runtime-worker-thread';

// info 支持的协议端点（对应供应商 apiProtocol，openai-completions 为缺省协议）
const DIRECT_PROTOCOLS = [
  'anthropic-messages',
  'openai-responses',
  'openai-completions',
] as const;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isAlreadyExists(error: unknown): boolean {
  return (error as NodeJS.ErrnoException).code === 'EEXIST';
}

function isMissing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException).code === 'ENOENT';
}

function parseLockOwner(content: string): LockOwner | undefined {
  try {
    const owner = JSON.parse(content) as Partial<LockOwner>;
    if (
      owner.version === 1 &&
      Number.isSafeInteger(owner.pid) &&
      Number(owner.pid) > 0 &&
      typeof owner.token === 'string' &&
      owner.token.length > 0
    ) {
      return owner as LockOwner;
    }
  } catch {
    // info 外部工具生成的锁无所有者元数据，视为非孤儿，不回收
  }
  return undefined;
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'ESRCH';
  }
}

// info 回收孤儿锁：所有者进程已退出（或锁内容非本应用元数据格式）时删除旧锁
async function reclaimOrphanedLock(lockPath: string): Promise<boolean> {
  let observed: string;
  try {
    observed = await fs.readFile(lockPath, 'utf8');
  } catch (error) {
    if (isMissing(error)) return true;
    throw error;
  }

  const owner = parseLockOwner(observed);
  if (!owner || isProcessAlive(owner.pid)) return false;

  try {
    if ((await fs.readFile(lockPath, 'utf8')) !== observed) return false;
    await fs.unlink(lockPath);
    return true;
  } catch (error) {
    if (isMissing(error)) return true;
    throw error;
  }
}

// info 创建独占锁（wx 模式，失败即 EEXIST）
async function createLock(lockPath: string): Promise<HeldLock> {
  const handle = await fs.open(lockPath, 'wx', FILE_MODE);
  try {
    const owner: LockOwner = {
      version: 1,
      pid: process.pid,
      token: crypto.randomUUID(),
    };
    await handle.writeFile(JSON.stringify(owner), 'utf8');
    return { lockPath, handle };
  } catch (error) {
    await handle.close().catch(() => undefined);
    await fs.unlink(lockPath).catch(() => undefined);
    throw error;
  }
}

// info 获取文件锁：争用失败按指数退避重试，超时抛错
async function acquireLock(filePath: string): Promise<HeldLock> {
  const lockPath = `${filePath}.lock`;
  const startedAt = Date.now();
  let backoff = LOCK_INITIAL_DELAY_MS;

  // info 无限循环：成功创建锁返回，超时抛错，其余争用退避重试
  for (;;) {
    try {
      return await createLock(lockPath);
    } catch (error) {
      if (!isAlreadyExists(error)) throw error;
      if (await reclaimOrphanedLock(lockPath)) continue;
      const elapsed = Date.now() - startedAt;
      if (elapsed >= LOCK_TIMEOUT_MS) {
        throw new Error(
          `Timed out waiting for DeepSeek Harness config lock: ${path.basename(lockPath)}`,
        );
      }
      await delay(Math.min(backoff, LOCK_TIMEOUT_MS - elapsed));
      backoff = Math.min(backoff * 2, LOCK_MAX_DELAY_MS);
    }
  }
}

// info 按序获取两个配置文件锁，任一失败则释放已持锁
async function acquireConfigLocks(
  credentialsPath: string,
  settingsPath: string,
): Promise<HeldLock[]> {
  const locks: HeldLock[] = [];
  try {
    locks.push(await acquireLock(credentialsPath));
    locks.push(await acquireLock(settingsPath));
    return locks;
  } catch (error) {
    await releaseLocks(locks);
    throw error;
  }
}

async function releaseLocks(locks: HeldLock[]): Promise<void> {
  let releaseError: unknown;
  for (const lock of [...locks].reverse()) {
    try {
      await lock.handle.close();
      await fs.unlink(lock.lockPath);
    } catch (error) {
      releaseError ??= error;
    }
  }
  if (releaseError) throw releaseError;
}

// info 读取文件快照（文件不存在返回无内容快照）
async function readSnapshot(filePath: string): Promise<FileSnapshot> {
  try {
    return { filePath, content: await fs.readFile(filePath, 'utf8') };
  } catch (error) {
    if (isMissing(error)) return { filePath };
    throw error;
  }
}

// info 解析 YAML 文档（空/缺失 → 空 map；非法 YAML 抛可读错误）
function parseMappingDocument(snapshot: FileSnapshot): Document {
  // info 空内容按空 mapping 解析（parseDocument 空串返回 null contents，改喂 {} 保持类型安全）
  const source =
    snapshot.content === undefined || snapshot.content.trim() === ''
      ? '{}'
      : snapshot.content;
  const document = parseDocument(source);
  if (document.errors.length > 0) {
    throw new Error(
      `Invalid DeepSeek Harness YAML in ${path.basename(snapshot.filePath)}: ${describeYamlError(
        document.errors[0],
      )}`,
    );
  }
  if (!isMap(document.contents)) {
    throw new Error(
      `DeepSeek Harness ${path.basename(snapshot.filePath)} must contain a YAML mapping`,
    );
  }
  return document;
}

function describeYamlError(error: YAMLError): string {
  const at = error.linePos?.[0];
  const location = at ? ` at line ${at.line}, column ${at.col}` : '';
  return `${error.code}${location}`;
}

// info 更新受管模型的 models 段（id/name/input 固定写，其余可选字段清理避免残留）
function updateManagedModel(
  document: Document,
  projection: DeepSeekHarnessProjection,
): void {
  const modelsPath = ['llm-pi-ai', 'providers', projection.route, 'models'];
  if (!document.hasIn(modelsPath))
    document.setIn(modelsPath, document.createNode([]));
  const models = document.getIn(modelsPath, true);
  if (!isSeq(models)) {
    throw new Error(
      `DeepSeek Harness route ${projection.route} has a non-list models field`,
    );
  }

  let model = models.items.find(
    (item) => isMap(item) && item.get('id') === projection.modelId,
  );
  if (!model) {
    model = document.createNode({ id: projection.modelId });
    models.add(model);
  }
  if (!isMap(model)) {
    throw new Error(
      `DeepSeek Harness route ${projection.route} contains an invalid model entry`,
    );
  }

  model.set('id', projection.modelId);
  if (projection.model.name) model.set('name', projection.model.name);
  else model.delete('name');
  // info yuan 无模型元数据，按文本输入处理，避免 DSH 校验失败
  model.set('input', ['text']);
  model.delete('contextWindow');
  model.delete('maxTokens');
  model.delete('reasoningEfforts');
}

// info 渲染 settings.yaml（含 route 所有权保护：已存在但 apiKeyEnv 不符则拒写）
function renderSettings(
  snapshot: FileSnapshot,
  projection: DeepSeekHarnessProjection,
): string {
  const document = parseMappingDocument(snapshot);
  const routePath = ['llm-pi-ai', 'providers', projection.route];
  if (document.hasIn(routePath)) {
    const credentialRef = document.getIn([...routePath, 'apiKeyEnv']);
    if (credentialRef !== projection.credentialRef) {
      throw new Error(
        `DeepSeek Harness route ${projection.route} is not owned by Yuan Platform`,
      );
    }
  }

  document.setIn([...routePath, 'apiKeyEnv'], projection.credentialRef);
  document.setIn([...routePath, 'displayName'], projection.displayName);
  document.setIn([...routePath, 'api'], projection.protocol);
  document.setIn([...routePath, 'baseURL'], projection.baseUrl);
  document.deleteIn([...routePath, 'headers']);
  updateManagedModel(document, projection);
  document.setIn(['agent-default-model', 'provider'], projection.route);
  document.setIn(['agent-default-model', 'model'], projection.modelId);
  document.deleteIn(['agent-default-model', 'reasoningEffort']);
  if (projection.agentPreset !== 'inherit') {
    document.setIn(['agent-presets', 'default'], projection.agentPreset);
  }
  return document.toString();
}

// info 渲染 .credentials.yaml（credentialRef 校验 + 写入密钥）
// info DSH 0.1.1 将条目嵌套到 version:1 + refs: 且拒绝未知顶层键；
// info 已有 version:1 文档走嵌套布局并清理本应用遗留的顶层受管 key，其余文档保持平铺（旧版可读）
function renderCredentials(
  snapshot: FileSnapshot,
  credentialRef: string,
  credentialValue: string,
): string {
  const document = parseMappingDocument(snapshot);
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(credentialRef)) {
    throw new Error(
      `DeepSeek Harness credential reference ${JSON.stringify(credentialRef)} is invalid`,
    );
  }
  // info DSH 0.1.1 要求凭据嵌套在 version: 1 + refs 下，且拒绝任何未知顶层 key。
  // info 若文件已是 version-1 布局：写入 refs 并清理旧版写入的顶层受管 key；
  // info 若仍为旧 flat 布局：保持顶层写入，由 DSH 0.1.1 启动时自行迁移。
  if (document.get('version') === 1) {
    if (document.getIn(['refs']) == null) {
      document.setIn(['refs'], document.createNode({}));
    }
    // info 清理被旧版本本应用写脏的顶层受管 key：DSH 0.1.1 拒绝任何未知顶层键
    if (isMap(document.contents)) {
      for (const pair of [...document.contents.items]) {
        const rawKey = (pair.key as { value?: unknown })?.value;
        const key = typeof rawKey === 'string' ? rawKey : String(pair.key);
        if (MANAGED_CREDENTIAL_REF_RE.test(key)) document.delete(key);
      }
    }
    document.setIn(['refs', credentialRef], credentialValue);
  } else {
    document.setIn([credentialRef], credentialValue);
  }
  return document.toString();
}

// info 原子写文件：tmp + rename，避免中途崩溃留下半截文件
async function atomicWriteFile(
  filePath: string,
  content: string,
  mode: number,
): Promise<void> {
  const tmpPath = `${filePath}.tmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
  await fs.writeFile(tmpPath, content, { mode });
  try {
    await fs.rename(tmpPath, filePath);
  } catch (error) {
    await fs.unlink(tmpPath).catch(() => undefined);
    throw error;
  }
}

// info 恢复单个快照（原文件不存在则删除，否则原子写回）
async function restoreSnapshot(snapshot: FileSnapshot): Promise<void> {
  if (snapshot.content === undefined) {
    await fs.unlink(snapshot.filePath).catch((error) => {
      if (!isMissing(error)) throw error;
    });
  } else {
    await atomicWriteFile(snapshot.filePath, snapshot.content, FILE_MODE);
  }
}

async function restoreSnapshots(
  settings: FileSnapshot,
  credentials: FileSnapshot,
): Promise<void> {
  const failures: unknown[] = [];
  for (const snapshot of [settings, credentials]) {
    await restoreSnapshot(snapshot).catch((error) => failures.push(error));
  }
  if (failures.length > 0) {
    throw new AggregateError(
      failures,
      'Failed to restore DeepSeek Harness config files',
    );
  }
}

function sameSnapshotContent(
  snapshot: FileSnapshot,
  expected: string,
): boolean {
  return snapshot.content === expected;
}

/**
 * 解析 DSH direct 模式的端点与协议
 * info 依据账户 apiProtocol（缺省 openai-completions）与 baseUrl 推导：
 * info anthropic-messages 用裸 host（二进制自行追加 /v1/messages），其余协议追加 /v1
 */
export function resolveDeepSeekHarnessEndpoint(
  account: { apiProtocol?: string; baseUrl?: string },
  providerId: string,
): { protocol: DeepSeekHarnessProtocol; baseUrl: string } {
  const protocol = (DIRECT_PROTOCOLS as readonly string[]).includes(
    account.apiProtocol ?? '',
  )
    ? (account.apiProtocol as DeepSeekHarnessProtocol)
    : 'openai-completions';
  const rawBaseUrl = account.baseUrl;
  if (!rawBaseUrl) {
    throw new Error(
      `Provider ${providerId} has no API host configured for DeepSeek Harness`,
    );
  }
  const normalized = rawBaseUrl.trim().replace(/\/+$/, '');
  const baseUrl =
    protocol === 'anthropic-messages'
      ? normalized.replace(/\/v\d+\/?$/i, '')
      : normalized.endsWith('/v1') || normalized.endsWith('/v1/')
        ? normalized
        : `${normalized}/v1`;
  return { protocol, baseUrl };
}

/**
 * 派生 direct 模式的 route 与凭据引用
 * info route 基于 providerId + protocol 的 sha256 前 12 位，凭据环境变量为大写哈希形式
 */
export function createDeepSeekHarnessDirectIdentity(
  providerId: string,
  protocol: DeepSeekHarnessProtocol,
): { route: string; credentialRef: string } {
  const hash = crypto
    .createHash('sha256')
    .update(`${providerId}\0${protocol}`)
    .digest('hex')
    .slice(0, 12);
  return {
    route: `yuan-codemate-${hash}`,
    credentialRef: `YUAN_CODEMATE_${hash.toUpperCase()}_API_KEY`,
  };
}

/**
 * 写盘 DSH 配置（事务性：先快照 → 渲染 → 原子写 → 失败回滚）
 * info 返回 receipt 供失败/取消时回滚（回滚前校验磁盘内容未被他方修改）
 */
export async function writeDeepSeekHarnessConfig(
  configDir: string,
  projection: DeepSeekHarnessProjection,
): Promise<DeepSeekHarnessConfigReceipt> {
  await fs.mkdir(configDir, { recursive: true, mode: 0o700 });
  const credentialsPath = path.join(configDir, CREDENTIALS_FILE);
  const settingsPath = path.join(configDir, SETTINGS_FILE);
  const locks = await acquireConfigLocks(credentialsPath, settingsPath);

  try {
    const credentials = await readSnapshot(credentialsPath);
    const settings = await readSnapshot(settingsPath);
    const writtenCredentials = renderCredentials(
      credentials,
      projection.credentialRef,
      projection.credentialValue,
    );
    const writtenSettings = renderSettings(settings, projection);

    try {
      await atomicWriteFile(credentialsPath, writtenCredentials, FILE_MODE);
      await atomicWriteFile(settingsPath, writtenSettings, FILE_MODE);
    } catch (error) {
      try {
        await restoreSnapshots(settings, credentials);
      } catch (rollbackError) {
        throw new AggregateError(
          [error, rollbackError],
          'Failed to roll back DeepSeek Harness config transaction',
        );
      }
      throw error;
    }

    return {
      credentials: { ...credentials, written: writtenCredentials },
      settings: { ...settings, written: writtenSettings },
    };
  } finally {
    await releaseLocks(locks);
  }
}

/**
 * 回滚 DSH 配置（receipt 中的 written 内容与磁盘一致时才回滚，避免覆盖并发修改）
 * info 返回 false 表示磁盘已被他方修改，跳过回滚
 */
export async function rollbackDeepSeekHarnessConfig(
  receipt: DeepSeekHarnessConfigReceipt,
): Promise<boolean> {
  const locks = await acquireConfigLocks(
    receipt.credentials.filePath,
    receipt.settings.filePath,
  );
  try {
    const currentCredentials = await readSnapshot(receipt.credentials.filePath);
    const currentSettings = await readSnapshot(receipt.settings.filePath);
    if (
      !sameSnapshotContent(currentCredentials, receipt.credentials.written) ||
      !sameSnapshotContent(currentSettings, receipt.settings.written)
    ) {
      return false;
    }
    await restoreSnapshots(receipt.settings, receipt.credentials);
    return true;
  } finally {
    await releaseLocks(locks);
  }
}

/**
 * 确保 DSH home patch（~/.dsh/cordis.patch.yml）含 code-runtime 条目
 * info PTC/code 预设依赖 host 的 ctx.codeRuntime 服务；home patch 每次 dsh 启动
 * info 由 profile-boot 注入所有 profile，注入 code-runtime 对其它预设无副作用。
 * info 仅当文件缺失/为空或为合法序列时写入；其它格式（如手写 map）保持原样不覆盖。
 */
export async function ensureDshHomePatch(configDir: string): Promise<void> {
  const patchPath = path.join(configDir, HOME_PATCH_FILE);
  const snapshot = await readSnapshot(patchPath);
  const source =
    snapshot.content === undefined || snapshot.content.trim() === ''
      ? '[]'
      : snapshot.content;
  const document = parseDocument(source);
  if (document.errors.length > 0) {
    throw new Error(
      `Invalid DeepSeek Harness home patch YAML in ${path.basename(patchPath)}: ${describeYamlError(
        document.errors[0],
      )}`,
    );
  }
  // info 非序列内容视为用户手写格式，不覆盖
  const entries = document.getIn([], true);
  if (!isSeq(entries)) return;
  const alreadyRegistered = entries.items.some(
    (item) => isMap(item) && item.get('id') === CODE_RUNTIME_ENTRY_ID,
  );
  if (alreadyRegistered) return;
  entries.add(
    document.createNode({
      id: CODE_RUNTIME_ENTRY_ID,
      name: CODE_RUNTIME_SPECIFIER,
    }),
  );
  await fs.mkdir(configDir, { recursive: true, mode: 0o700 });
  await atomicWriteFile(patchPath, document.toString(), FILE_MODE);
}
