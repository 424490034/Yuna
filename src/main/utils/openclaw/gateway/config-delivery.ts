import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import JSON5 from 'json5';
import type { GatewayManager } from './manager';
import { withConfigLock } from '../utils/config-mutex';
import { resolveOpenClawConfigPath } from '../utils/paths';

export type OpenClawConfig = Record<string, unknown>;
/** Mutators may be replayed after a compare-and-swap conflict and must not perform external writes. */
export type OpenClawConfigMutator = (
  config: OpenClawConfig,
) => void | Promise<void>;

type ConfigDeliveryGatewayManager = Pick<GatewayManager, 'getStatus' | 'rpc'>;

interface ConfigSnapshot {
  config?: unknown;
  raw?: unknown;
  hash?: unknown;
}

interface ActiveMutationContext {
  config: OpenClawConfig;
  active: boolean;
  sourceExists: boolean;
}

export interface OpenClawConfigSnapshot {
  config: OpenClawConfig;
  exists: boolean;
}

interface FileConfigSnapshot {
  config: OpenClawConfig;
  raw: string | undefined;
}

/** 文件配置缓存项：按路径 + mtime/size 命中，避免每次读取都 JSON5 重解析 */
interface CachedFileConfig {
  path: string;
  mtimeMs: number;
  size: number;
  raw: string;
  config: OpenClawConfig;
}

let gatewayManager: ConfigDeliveryGatewayManager | undefined;
let transactionTail: Promise<void> = Promise.resolve();
const activeMutation = new AsyncLocalStorage<ActiveMutationContext>();
/** 最近一次解析成功的配置文件（返回给调用方的 config 为克隆副本，防调用方修改污染缓存） */
let fileConfigCache: CachedFileConfig | null = null;

function parseConfig(raw: string): OpenClawConfig {
  const parsed = JSON5.parse(raw) as unknown;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('OpenClaw config must be an object');
  }
  return parsed as OpenClawConfig;
}

function serializeConfig(config: OpenClawConfig): string {
  return `${JSON.stringify(config, null, 2)}\n`;
}

function parseRunningConfigSnapshot(snapshot: ConfigSnapshot | undefined): OpenClawConfig {
  if (snapshot?.config && typeof snapshot.config === 'object' && !Array.isArray(snapshot.config)) {
    return structuredClone(snapshot.config) as OpenClawConfig;
  }
  const raw = typeof snapshot?.raw === 'string' ? snapshot.raw : '';
  if (!raw.trim()) {
    throw new Error('Gateway config.get returned an incomplete config snapshot');
  }
  return parseConfig(raw);
}

function isBaseHashConflict(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /config changed since last load; re-run config\.get and retry/i.test(message);
}

// info 判断 config.set 的 RPC 响应是否丢失（超时/网关停止/连接断开/服务重启）
function isConfigSetResponseLost(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return message.includes('RPC timeout: config.set')
    || message.includes('Gateway stopped')
    || message.includes('Gateway not connected')
    || message.includes('Gateway service restart')
    || message.includes('Failed to send RPC request:');
}

// info 响应丢失时回读磁盘持久化配置，若与目标配置深比较一致则视为提交成功
async function acceptPersistedConfigSetCommitIfMatched(config: OpenClawConfig): Promise<boolean> {
  const persisted = await readFileConfig(resolveOpenClawConfigPath());
  return isDeepStrictEqual(persisted.config, config);
}

async function mutateRunningConfig(
  manager: ConfigDeliveryGatewayManager,
  mutator: OpenClawConfigMutator,
): Promise<boolean> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const snapshot = await manager.rpc<ConfigSnapshot>('config.get', {});
    const hash = typeof snapshot?.hash === 'string' ? snapshot.hash.trim() : '';
    if (!hash) {
      throw new Error('Gateway config.get returned an incomplete config snapshot');
    }

    const config = parseRunningConfigSnapshot(snapshot);
    if (!await applyMutator(config, mutator, true)) return false;

    try {
      await manager.rpc('config.set', {
        raw: serializeConfig(config),
        baseHash: hash,
      });
      return true;
    } catch (error) {
      if (attempt === 0 && isBaseHashConflict(error)) continue;

      // info config.set 可能在持久化落盘后才以 1012 关闭连接，响应未送达。
      // 重连可在 RPC 超时前恢复运行态，因此响应丢失时校验持久化快照而非直接抛错。
      if (manager.getStatus().state !== 'running' || isConfigSetResponseLost(error)) {
        if (await acceptPersistedConfigSetCommitIfMatched(config)) return true;
      }
      throw error;
    }
  }

  return false;
}

async function applyMutator(
  config: OpenClawConfig,
  mutator: OpenClawConfigMutator,
  sourceExists: boolean,
): Promise<boolean> {
  const baseline = structuredClone(config);
  const context: ActiveMutationContext = { config, active: true, sourceExists };
  try {
    await activeMutation.run(context, async () => await mutator(config));
  } finally {
    context.active = false;
  }
  return !isDeepStrictEqual(config, baseline);
}

async function applyNestedMutator(
  context: ActiveMutationContext,
  mutator: OpenClawConfigMutator,
): Promise<boolean> {
  const baseline = structuredClone(context.config);
  await mutator(context.config);
  return !isDeepStrictEqual(context.config, baseline);
}

async function readFileConfig(configPath: string): Promise<FileConfigSnapshot> {
  try {
    const fileStat = await stat(configPath);
    if (
      fileConfigCache !== null &&
      fileConfigCache.path === configPath &&
      fileConfigCache.mtimeMs === fileStat.mtimeMs &&
      fileConfigCache.size === fileStat.size
    ) {
      return {
        config: structuredClone(fileConfigCache.config) as OpenClawConfig,
        raw: fileConfigCache.raw,
      };
    }
    const raw = await readFile(configPath, 'utf8');
    const config = parseConfig(raw);
    fileConfigCache = { path: configPath, mtimeMs: fileStat.mtimeMs, size: fileStat.size, raw, config };
    return { config: structuredClone(config) as OpenClawConfig, raw };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      if (fileConfigCache?.path === configPath) {
        fileConfigCache = null;
      }
      return { config: {}, raw: undefined };
    }
    throw error;
  }
}

async function readFileRaw(configPath: string): Promise<string | undefined> {
  try {
    return await readFile(configPath, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

async function removeTemporaryFile(temporaryPath: string): Promise<void> {
  try {
    await unlink(temporaryPath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}

async function mutateFileConfig(
  manager: ConfigDeliveryGatewayManager | undefined,
  mutator: OpenClawConfigMutator,
): Promise<boolean> {
  return await withConfigLock(async () => {
    const configPath = resolveOpenClawConfigPath();
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const snapshot = await readFileConfig(configPath);
      const changed = await applyMutator(snapshot.config, mutator, snapshot.raw !== undefined);

      if (manager?.getStatus().state === 'running') {
        return await mutateRunningConfig(manager, mutator);
      }
      if (!changed) return false;

      await mkdir(dirname(configPath), { recursive: true });
      const temporaryPath = `${configPath}.${process.pid}.${randomUUID()}.tmp`;
      await writeFile(temporaryPath, serializeConfig(snapshot.config), {
        encoding: 'utf8',
        flag: 'wx',
        mode: 0o600,
      });

      try {
        if (manager?.getStatus().state === 'running') {
          return await mutateRunningConfig(manager, mutator);
        }

        const currentRaw = await readFileRaw(configPath);
        if (manager?.getStatus().state === 'running') {
          return await mutateRunningConfig(manager, mutator);
        }
        if (currentRaw !== snapshot.raw) {
          if (attempt === 0) continue;
          throw new Error('OpenClaw config changed during file mutation; retry the mutation');
        }

        await rename(temporaryPath, configPath);
        // info 文件替换后使缓存失效，下一次读取获取新 mtime/size
        fileConfigCache = null;
        return true;
      } finally {
        await removeTemporaryFile(temporaryPath);
      }
    }

    return false;
  });
}

async function runMutation(mutator: OpenClawConfigMutator): Promise<boolean> {
  const manager = gatewayManager;
  if (manager?.getStatus().state === 'running') {
    return await mutateRunningConfig(manager, mutator);
  }
  return await mutateFileConfig(manager, mutator);
}

async function runRead(): Promise<OpenClawConfigSnapshot> {
  const manager = gatewayManager;
  if (manager?.getStatus().state === 'running') {
    const snapshot = await manager.rpc<ConfigSnapshot>('config.get', {});
    return { config: parseRunningConfigSnapshot(snapshot), exists: true };
  }

  const snapshot = await readFileConfig(resolveOpenClawConfigPath());
  return { config: snapshot.config, exists: snapshot.raw !== undefined };
}

async function runSecretsReload(): Promise<boolean> {
  const manager = gatewayManager;
  if (manager?.getStatus().state !== 'running') return false;
  await manager.rpc('secrets.reload', {});
  return true;
}

export function registerOpenClawConfigCoordinator(
  manager: ConfigDeliveryGatewayManager,
): void {
  gatewayManager = manager;
}

export function mutateOpenClawConfig(
  mutator: OpenClawConfigMutator,
): Promise<boolean> {
  const context = activeMutation.getStore();
  if (context?.active) {
    return applyNestedMutator(context, mutator);
  }

  const transaction = transactionTail.then(
    () => runMutation(mutator),
    () => runMutation(mutator),
  );
  transactionTail = transaction.then(
    () => undefined,
    () => undefined,
  );
  return transaction;
}

export function readOpenClawConfigSnapshot(): Promise<OpenClawConfigSnapshot> {
  const context = activeMutation.getStore();
  if (context?.active) {
    return Promise.resolve({
      config: structuredClone(context.config),
      exists: context.sourceExists,
    });
  }

  const transaction = transactionTail.then(
    () => runRead(),
    () => runRead(),
  );
  transactionTail = transaction.then(
    () => undefined,
    () => undefined,
  );
  return transaction;
}

export function reloadOpenClawSecretsIfRunning(): Promise<boolean> {
  const transaction = transactionTail.then(
    () => runSecretsReload(),
    () => runSecretsReload(),
  );
  transactionTail = transaction.then(
    () => undefined,
    () => undefined,
  );
  return transaction;
}

export function resetOpenClawConfigCoordinatorForTests(): void {
  gatewayManager = undefined;
  transactionTail = Promise.resolve();
  fileConfigCache = null;
}
