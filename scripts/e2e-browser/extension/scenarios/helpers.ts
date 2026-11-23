// info 场景通用步骤：轮询、弹窗配对、连接确认、下载校验与撤销
import * as fs from 'node:fs';
import * as path from 'node:path';
import type {
  ExtensionSession,
  ScenarioDeps,
} from '../types';
import type { FixtureRequestRecord } from '../downloadFixture';
import type { TrustedClientInfo } from '../../../../src/main/utils/downloadBridge/types';

// info 下载产物文件名序号，避免同名冲突
let downloadSequence = 0;

/**
 * 读取统一扩展中的下载配置
 * @param storage 扩展存储
 * @returns 下载配置
 */
export function readDownloadConfig(
  storage: Record<string, unknown>,
): Record<string, unknown> {
  const value = storage.download;
  return value && typeof value === 'object'
    ? (value as Record<string, unknown>)
    : {};
}

// info 轮询选项
interface PollOptions {
  // info 超时毫秒
  timeoutMs?: number;
  // info 间隔毫秒
  intervalMs?: number;
  // info 等待描述
  label: string;
}

/**
 * 轮询直到回调返回非 null
 * @param check 检查回调
 * @param options 轮询选项
 * @returns 回调结果
 */
export async function poll<T>(
  check: () => Promise<T | null>,
  options: PollOptions,
): Promise<T> {
  const timeoutMs = options.timeoutMs ?? 30_000;
  const intervalMs = options.intervalMs ?? 300;
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown = null;
  while (Date.now() < deadline) {
    try {
      const value = await check();
      if (value !== null) {
        return value;
      }
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  throw new Error(`${options.label} 超时（${timeoutMs}ms）`, {
    cause: lastError,
  });
}

/**
 * 生成场景 profile 目录
 * @param deps 场景依赖
 * @param name 场景名
 * @returns profile 路径
 */
export function profileDir(deps: ScenarioDeps, name: string): string {
  return path.join(deps.profileRoot, `${deps.browser}-${name}`);
}

/**
 * 通过弹窗完成配对并等待实时连接
 * @param deps 场景依赖
 * @param session 扩展会话
 * @returns 客户端标识与安装标识
 */
export async function pairViaPopup(
  deps: ScenarioDeps,
  session: ExtensionSession,
): Promise<{ clientId: string; installationId: string }> {
  const health = await deps.client.health();
  const port = health.port;
  if (typeof port !== 'number') {
    throw new Error('本地下载桥端口不可用');
  }
  await session.openPopup();
  const start = await deps.client.pairStart();
  const code = start.pair.code;
  const pairId = start.pair.pairId;
  await session.fillLabel('本地桥端口', String(port));
  await session.fillLabel('配对码', code);
  await session.clickText('配对');
  try {
    await poll(
      async () => {
        const status = await deps.client.pairStatus({ pairId });
        return status.pair?.status === 'awaiting-confirmation' ? true : null;
      },
      { timeoutMs: 20_000, label: '等待扩展提交配对码' },
    );
  } catch (error) {
    const storage = await session.readStorage().catch(() => ({}));
    const body = await session.readBodyText().catch(() => '');
    throw new Error(
      `等待扩展提交配对码失败；storage=${JSON.stringify(storage).slice(0, 2000)}；body=${body.slice(-1000)}`,
      { cause: error },
    );
  }
  await deps.client.approvePair(pairId);
  await poll(
    async () => {
      const storage = await session.readStorage();
      const download = readDownloadConfig(storage);
      return typeof download.token === 'string' &&
        download.token.length > 0
        ? true
        : null;
    },
    { timeoutMs: 25_000, label: '等待扩展领取令牌' },
  );
  const storage = await session.readStorage();
  const download = readDownloadConfig(storage);
  const installationId = String(download.installationId ?? '');
  if (!installationId) {
    throw new Error('扩展安装标识缺失');
  }
  let connected: TrustedClientInfo;
  try {
    connected = await waitForConnectedClient(deps, installationId);
  } catch (error) {
    const diagnosticStorage = await session.readStorage().catch(() => ({}));
    const diagnosticBody = await session.readBodyText().catch(() => '');
    throw new Error(
      `等待扩展实时连接失败；storage=${JSON.stringify(diagnosticStorage).slice(0, 2000)}；body=${diagnosticBody.slice(-1000)}`,
      { cause: error },
    );
  }
  await session.writeStorage({
    download: {
      ...(download && typeof download === 'object' ? download : {}),
      allowPrivate: true,
      preferNative: false,
      autoIntercept: true,
    },
  });
  return { clientId: connected.id, installationId };
}

/**
 * 等待指定安装标识的客户端建立实时连接
 * @param deps 场景依赖
 * @param installationId 安装标识
 * @returns 可信客户端
 */
export async function waitForConnectedClient(
  deps: ScenarioDeps,
  installationId: string,
): Promise<TrustedClientInfo> {
  return poll(
    async () => {
      const list = await deps.client.clientsList();
      return (
        list.clients.find(
          (item) =>
            item.installationId === installationId && item.connected,
        ) ?? null
      );
    },
    { timeoutMs: 25_000, label: '等待扩展实时连接' },
  );
}

/**
 * 校验下载文件逐字节匹配
 * @param filePath 文件路径
 * @returns 是否匹配
 */
async function fileMatches(filePath: string): Promise<boolean> {
  try {
    const stat = await fs.promises.stat(filePath);
    if (!stat.isFile() || stat.size !== 1024) {
      return false;
    }
    const data = await fs.promises.readFile(filePath);
    return data.length === 1024 && data.every((byte) => byte === 0x42);
  } catch {
    return false;
  }
}

/**
 * 校验 fixture 记录的请求头
 * @param record 请求记录
 * @param browser 浏览器种类
 */
function assertRequestHeaders(
  record: FixtureRequestRecord,
  browser: ScenarioDeps['browser'],
): void {
  const userAgent = record.headers['user-agent'] ?? '';
  if (browser === 'firefox') {
    if (!/Firefox\//.test(userAgent)) {
      throw new Error(`下载 UA 不是 Firefox：${userAgent}`);
    }
  } else if (browser === 'edge') {
    if (!/Edg\//.test(userAgent)) {
      throw new Error(`下载 UA 不是 Edge：${userAgent}`);
    }
  } else if (!/Chrome\//.test(userAgent) || /Edg\//.test(userAgent)) {
    throw new Error(`下载 UA 不是 Chrome：${userAgent}`);
  }
  if (!record.headers.referer) {
    throw new Error('下载请求缺少 Referer');
  }
  if (!record.headers.cookie?.includes('yuna_e2e=1')) {
    throw new Error(`下载请求缺少 Cookie：${record.headers.cookie ?? '空'}`);
  }
}

/**
 * 触发一次下载并等待 aria2 目标文件逐字节匹配
 * @param deps 场景依赖
 * @param session 扩展会话
 * @param prefix 文件名前缀
 * @returns 证据文本
 */
export async function downloadOnce(
  deps: ScenarioDeps,
  session: ExtensionSession,
  prefix: string,
): Promise<string[]> {
  downloadSequence += 1;
  const name = `${prefix}-${Date.now()}-${downloadSequence}.bin`;
  const url = `${deps.fixtureBaseUrl}/download/${encodeURIComponent(name)}`;
  const before = deps.fixture.downloadRequests().length;
  await session.triggerDownload(url);
  const filePath = path.join(deps.downloadDir, name);
  await poll(async () => ((await fileMatches(filePath)) ? true : null), {
    timeoutMs: 90_000,
    intervalMs: 500,
    label: `等待下载文件 ${name}`,
  });
  const records = deps.fixture.downloadRequests().slice(before);
  const record = records.find(
    (item) => item.path === `/download/${encodeURIComponent(name)}`,
  );
  if (!record) {
    throw new Error('fixture 未收到下载请求');
  }
  assertRequestHeaders(record, deps.browser);
  const badge = await session.readBadge().catch(() => '');
  const evidence = [
    `file=${name}`,
    `bytes=1024*0x42`,
    `ua=${record.headers['user-agent'] ?? ''}`,
    `referer=${record.headers.referer ?? ''}`,
    `cookie=${record.headers.cookie ?? ''}`,
    `badge=${badge || '空'}`,
  ];
  return evidence;
}

/**
 * 撤销客户端并等待扩展清除令牌
 * @param deps 场景依赖
 * @param session 扩展会话
 * @param clientId 客户端标识
 */
export async function revokeAndWait(
  deps: ScenarioDeps,
  session: ExtensionSession,
  clientId: string,
): Promise<void> {
  const result = await deps.client.clientsRevoke(clientId);
  if (!result.ok) {
    throw new Error(`撤销客户端失败：${clientId}`);
  }
  await poll(
    async () => {
      const storage = await session.readStorage();
      const download = readDownloadConfig(storage);
      const token = download.token;
      return token === '' || token === undefined ? true : null;
    },
    { timeoutMs: 20_000, label: '等待扩展清除撤销令牌' },
  );
}
