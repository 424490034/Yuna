import type EngineClient from '../aria2/core/EngineClient';
import { Aria2Application } from '../aria2/Aria2Application';

/**
 * 等待 Aria2 引擎客户端可用
 *
 * 说明：
 * - Aria2Application.init() 内部会延迟约 2 秒初始化 engineClient
 * - 外部通过协议/argv 触发下载时，可能正好处在这 2 秒窗口期
 */
export async function ensureAria2EngineClientReady(
  timeoutMs = 15_000,
): Promise<EngineClient> {
  if (!Aria2Application.isRunning()) {
    await Aria2Application.init();
  }

  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const client = Aria2Application.engineClient;
    if (client && client.client) {
      return client;
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 200));
  }

  throw new Error('Aria2 引擎未就绪，请稍后重试');
}

/**
 * 通过 Aria2 引擎添加 URI 下载任务
 *
 * 这里直接调用 Aria2 RPC 的 addUri（批量 multicall）来生成任务记录并开始下载。
 * 对 magnet: 链接同样适用，Aria2 会自动解析元数据并进入下载队列。
 */
export async function quickStartAddUriTasks(uris: string[]): Promise<void> {
  if (uris.length === 0) {
    return;
  }

  const engineClient = await ensureAria2EngineClientReady();
  await engineClient.addUri({ uris });
}

