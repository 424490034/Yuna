import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { PAIR_ROUTES } from '../constants.js';
import { configError, usageError } from '../errors.js';
import { readJsonFile, writeConfigFile } from '../config.js';
import { pollPairing, requestPairing } from '../mdxp.js';
import { getDefaultConfigPath } from '../config.js';

// 默认配对超时 5 分钟
const PAIR_TIMEOUT_MS = 5 * 60 * 1000;
// 未显式提供端口时使用的 Headless 端口
const DEFAULT_REMOTE_PORT = 17800;

// 读取端口
function resolvePort(options, endpoint) {
  const port =
    options.port ??
    endpoint?.port ??
    endpoint?.ports?.[0] ??
    DEFAULT_REMOTE_PORT;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw usageError(`端口无效：${port}`);
  }
  return port;
}

// 读取现有配置并合并
function readConfig(configPath) {
  try {
    const result = readJsonFile(configPath, { tolerant: true });
    return result.value && typeof result.value === 'object'
      ? result.value
      : {};
  } catch {
    return {};
  }
}

// 格式化时间戳
function formatTime(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) {
    return '-';
  }
  return new Date(number).toISOString();
}

// 设备码配对并写入本地配置
async function runDevicePair(context) {
  const { options, endpoint, write, writeError, json, signal } = context;
  const port = resolvePort(options, endpoint);
  const protocol = options.protocol ?? (options.remote ? 'https' : 'http');
  const clientName = options.host
    ? `yuna-download@${options.host}`
    : 'yuna-download-cli';
  const request = await requestPairing({
    host: endpoint.host,
    port,
    protocol,
    clientName,
    timeout: options.timeout,
    fetchImpl: context.fetchImpl,
  });
  if (!request?.requestId || !request?.userCode) {
    throw configError('配对响应缺少 requestId 或 userCode');
  }
  writeError(`配对码：${request.userCode}\n`);
  writeError('请在下载中心「设置 → 集成 → 设备配对」中批准。\n');

  const deadline =
    Date.now() +
    (request.expiresAt
      ? Math.max(0, request.expiresAt - Date.now())
      : PAIR_TIMEOUT_MS);
  const interval = Math.max(1, Number(request.interval) || 2) * 1000;
  while (Date.now() < deadline) {
    if (signal?.aborted) {
      return 130;
    }
    const result = await pollPairing({
      host: endpoint.host,
      port,
      protocol,
      requestId: request.requestId,
      timeout: options.timeout,
      fetchImpl: context.fetchImpl,
    });
    if (result.status === 'approved' && result.token) {
      const configPath = options.config ?? getDefaultConfigPath();
      const next = {
        ...readConfig(configPath),
        host: endpoint.host,
        port,
        protocol,
        token: result.token,
      };
      writeConfigFile(configPath, next);
      if (json) {
        write(
          `${JSON.stringify({ ok: true, host: endpoint.host, port, protocol }, null, 2)}\n`,
        );
      } else {
        write(`配对成功，已保存到 ${path.resolve(configPath)}\n`);
      }
      return 0;
    }
    if (result.status === 'denied' || result.status === 'expired') {
      throw configError(`配对失败：${result.status}`);
    }
    await delay(interval, undefined, { signal }).catch(() => undefined);
  }
  throw configError('配对超时');
}

// 输出待批准配对请求
function printPending(context, requests) {
  if (context.json) {
    context.write(`${JSON.stringify({ ok: true, requests }, null, 2)}\n`);
    return;
  }
  if (requests.length === 0) {
    context.write('没有待批准的配对请求。\n');
    return;
  }
  context.write(`待批准配对请求（${requests.length}）：\n`);
  for (const item of requests) {
    context.write(
      `- requestId: ${item.requestId} | userCode: ${item.userCode} | clientName: ${item.clientName}\n`,
    );
    context.write(
      `  createdAt: ${formatTime(item.createdAt)} | expiresAt: ${formatTime(item.expiresAt)}\n`,
    );
  }
}

// 查看待批准配对请求
async function runPending(context, client) {
  const result = await client.get(PAIR_ROUTES.pending);
  const requests = Array.isArray(result?.requests)
    ? result.requests.map((item) => ({
        requestId: item.requestId,
        userCode: item.userCode,
        clientName: item.clientName,
        createdAt: item.createdAt,
        expiresAt: item.expiresAt,
      }))
    : [];
  printPending(context, requests);
  return requests;
}

// 批准或拒绝配对请求
async function runDecision(context, client, action, requestId) {
  const approve = action === 'approve';
  const result = await client.post(PAIR_ROUTES.approve, {
    requestId,
    approve,
  });
  if (context.json) {
    context.write(
      `${JSON.stringify(
        {
          ok: true,
          action,
          requestId,
          status: result?.status,
          expiresAt: result?.expiresAt,
        },
        null,
        2,
      )}\n`,
    );
    return result;
  }
  if (!approve) {
    context.write(`已拒绝配对请求 ${requestId}（状态 ${result?.status}）。\n`);
  } else if (result?.status !== 'approved') {
    context.write(`配对请求 ${requestId} 状态：${result?.status ?? '未知'}。\n`);
  } else {
    context.write(`已批准配对请求 ${requestId}，客户端可在有效期内轮询获取令牌。\n`);
  }
  return result;
}

// 配对命令入口：无子命令时执行设备码配对
export async function runPair(context) {
  const [action, requestId] = context.positionals;
  if (!action) {
    return runDevicePair(context);
  }
  const { client } = context;
  if (!client) {
    throw configError('配对管理需要可用的 Headless API 客户端');
  }
  if (action === 'pending') {
    return runPending(context, client);
  }
  return runDecision(context, client, action, requestId);
}
