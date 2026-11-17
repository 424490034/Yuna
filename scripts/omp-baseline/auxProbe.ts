/** 辅助服务基线探针：复用现有非默认账户并临时改指向本地端点，采集真实超时/失败。 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type { AddressInfo, Socket } from 'node:net';

/** 探针模型名（仅应答标识用）。 */
export const AUX_PROBE_MODEL = 'omp-aux-probe';

/** 探针端点行为：正常应答 / 拒绝应答 / 挂起不应答。 */
export type AuxProbeMode = 'ok' | 'fail' | 'stall';

/** 探针服务句柄。 */
export interface AuxProbeServer {
  /** 监听端口 */
  port: number;
  /** 切换端点行为 */
  setMode: (mode: AuxProbeMode) => void;
  /** 已接收请求数（用于确认辅助调用是否真实发生） */
  hits: () => number;
  /** 清零请求计数 */
  resetHits: () => void;
  /** 关闭服务并断开挂起连接 */
  close: () => Promise<void>;
}

/** 探针上下文：服务句柄 + 被借用的模型条目 + 账户还原函数。 */
export interface AuxProbeContext extends AuxProbeServer {
  /** 借用的现有模型条目 id（用作 find 判官模型） */
  entryId: string;
  /** 借用账户 id（日志展示） */
  accountId: string;
  /** 还原账户原始 baseUrl */
  restore: () => void;
}

/** 判断未知值是否为普通对象。 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 构造最小可用的 OpenAI 兼容应答体。 */
function buildProbeReply(): string {
  return JSON.stringify({
    id: 'omp-aux-probe',
    object: 'chat.completion',
    created: Date.now(),
    model: AUX_PROBE_MODEL,
    choices: [
      {
        index: 0,
        message: { role: 'assistant', content: '{"files":[]}' },
        finish_reason: 'stop',
      },
    ],
    usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
  });
}

/** 启动探针 HTTP 服务（端口由系统分配）。 */
export async function startAuxProbeServer(): Promise<AuxProbeServer> {
  let mode: AuxProbeMode = 'ok';
  let hitCount = 0;
  const sockets = new Set<Socket>();
  const server = http.createServer((request, response) => {
    hitCount += 1;
    request.resume();
    if (mode === 'stall') {
      // info 挂起：保持连接不返回，等待调用方硬超时中止
      return;
    }
    if (mode === 'fail') {
      response.writeHead(500, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ error: { message: 'omp aux probe failure' } }));
      return;
    }
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(buildProbeReply());
  });
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });
  const address = server.address() as AddressInfo | null;
  if (!address) {
    throw new Error('辅助服务探针未获得监听端口');
  }
  return {
    port: address.port,
    setMode: (next) => {
      mode = next;
    },
    hits: () => hitCount,
    resetHits: () => {
      hitCount = 0;
    },
    close: async () => {
      for (const socket of sockets) {
        socket.destroy();
      }
      sockets.clear();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

/** 读取设置文件中的模型条目列表。 */
function readModelEntries(settingsRaw: Record<string, unknown>): unknown[] {
  const root = isRecord(settingsRaw.IDE_YUNA_SETTINGS_STORE)
    ? settingsRaw.IDE_YUNA_SETTINGS_STORE
    : settingsRaw;
  const models = isRecord(root.models) ? root.models : undefined;
  return Array.isArray(models?.entries) ? models.entries : [];
}

/** 选择一个可借用的非默认账户及其现有模型条目。 */
function pickProbeTarget(input: {
  providers: Record<string, unknown>;
  settings: Record<string, unknown>;
}): { accountId: string; entryId: string; originalBaseUrl: string } | null {
  const accounts = isRecord(input.providers.providerAccounts)
    ? input.providers.providerAccounts
    : {};
  const defaultId =
    typeof input.providers.defaultProviderAccountId === 'string'
      ? input.providers.defaultProviderAccountId
      : '';
  const entries = readModelEntries(input.settings);
  for (const [accountId, rawAccount] of Object.entries(accounts)) {
    if (accountId === defaultId || !isRecord(rawAccount)) {
      continue;
    }
    if (typeof rawAccount.baseUrl !== 'string' || !rawAccount.baseUrl.trim()) {
      continue;
    }
    const entry = entries.find((item) => {
      if (!isRecord(item) || typeof item.id !== 'string') {
        return false;
      }
      return item.providerId === `ocp-${accountId}` || item.providerId === `oc-${accountId}`;
    });
    if (!isRecord(entry) || typeof entry.id !== 'string') {
      continue;
    }
    return {
      accountId,
      entryId: entry.id,
      originalBaseUrl: rawAccount.baseUrl,
    };
  }
  return null;
}

/** 写入借用账户的 baseUrl。 */
function writeAccountBaseUrl(
  providersPath: string,
  providers: Record<string, unknown>,
  accountId: string,
  baseUrl: string,
): void {
  const accounts = isRecord(providers.providerAccounts) ? providers.providerAccounts : {};
  const account = isRecord(accounts[accountId]) ? { ...accounts[accountId] } : null;
  if (!account) {
    return;
  }
  account.baseUrl = baseUrl;
  account.updatedAt = new Date().toISOString();
  const next = {
    ...providers,
    providerAccounts: { ...accounts, [accountId]: account },
  };
  fs.writeFileSync(providersPath, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
}

/**
 * 启动探针服务并把借用账户临时指向本地端点。
 * @param userDataDir 调试 userData 目录
 * @returns 探针上下文；无可用账户时返回 null
 */
export async function prepareAuxProbe(
  userDataDir: string,
): Promise<AuxProbeContext | null> {
  const providersPath = path.join(userDataDir, 'yuanx-providers.json');
  const settingsPath = path.join(userDataDir, 'ide-yuna-settings.json');
  if (!fs.existsSync(providersPath) || !fs.existsSync(settingsPath)) {
    return null;
  }
  let providersRaw: unknown;
  let settingsRaw: unknown;
  try {
    providersRaw = JSON.parse(fs.readFileSync(providersPath, 'utf8')) as unknown;
    settingsRaw = JSON.parse(fs.readFileSync(settingsPath, 'utf8')) as unknown;
  } catch {
    return null;
  }
  if (!isRecord(providersRaw) || !isRecord(settingsRaw)) {
    return null;
  }
  const target = pickProbeTarget({ providers: providersRaw, settings: settingsRaw });
  if (!target) {
    return null;
  }
  const server = await startAuxProbeServer();
  writeAccountBaseUrl(
    providersPath,
    providersRaw,
    target.accountId,
    `http://127.0.0.1:${server.port}/v1`,
  );
  return {
    ...server,
    entryId: target.entryId,
    accountId: target.accountId,
    restore: () => {
      writeAccountBaseUrl(providersPath, providersRaw, target.accountId, target.originalBaseUrl);
    },
  };
}
