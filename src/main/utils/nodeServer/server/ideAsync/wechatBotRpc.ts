/**
 * wechatBotRpc — 微信机器人扫码登录 RPC
 *
 * 承载四通道：
 * - startScan：向服务端取二维码并渲染为 PNG dataURL，同时启动后台轮询
 * - pollStatus：查询当前扫码阶段（二维码 / 状态文案 / 是否已完成）
 * - cancelScan：取消进行中的扫码会话
 * - disconnect：清除已保存的账号态
 *
 * 扫码成功后凭据落 IDE 侧独立账号态目录，与其他运行时的账号态完全隔离。
 */
import { randomUUID } from 'node:crypto';

import { aiLogger } from '../../../logger';
import {
  buildWechatCommonHeaders,
  buildWechatQrBody,
  buildWechatQrStatusUrl,
  collectLocalBotTokens,
  WECHAT_BOT_BASE_URL,
  WECHAT_BOT_TYPE,
  WECHAT_QR_POLL_TIMEOUT_MS,
  createWechatScanSession,
  isWechatScanReusable,
  resolveWechatScanTransition,
  type WechatBotCredentials,
  type WechatQrStatusResponse,
  type WechatScanSession,
  type WechatScanStage,
} from '../channels/wechat/wechatBotCore';
import { renderQrPngDataUrl } from '../channels/wechat/wechatBotQr';
import { deleteWechatAccount, listWechatAccounts, saveWechatAccount } from '../channels/wechat/wechatBotStore';
import { resolveLocalFakeEndpoint } from '../channels/testChannelEndpoints';

/** 进行中的扫码会话（按 sessionKey 索引，支持多窗口并行扫码） */
const scanSessions = new Map<string, WechatScanSession>();

/** 已完成扫码的凭据（按 sessionKey 索引，供面板取回） */
const scanResults = new Map<string, WechatBotCredentials>();

/** 解析扫码服务基址（本地模拟时指向本机 fake，生产默认官方地址） */
function resolveWechatScanBaseUrl(): string {
  return resolveLocalFakeEndpoint('YUNA_TEST_WECHAT_BASE_URL') ?? WECHAT_BOT_BASE_URL;
}

/** 请求二维码（POST；需上报本机已登录令牌，供服务端判定是否已绑定） */
async function fetchQrCode(
  apiBaseUrl: string,
  localTokens: string[],
): Promise<{ qrcode: string; qrcode_img_content: string }> {
  const base = apiBaseUrl.endsWith('/') ? apiBaseUrl : `${apiBaseUrl}/`;
  const url = new URL(`ilink/bot/get_bot_qrcode?bot_type=${encodeURIComponent(WECHAT_BOT_TYPE)}`, base);
  const response = await fetch(url.toString(), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...buildWechatCommonHeaders(),
    },
    body: JSON.stringify(buildWechatQrBody(localTokens)),
  });
  if (!response.ok) {
    throw new Error(`获取微信二维码失败: HTTP ${response.status}`);
  }
  return (await response.json()) as { qrcode: string; qrcode_img_content: string };
}

/**
 * 轮询二维码状态（GET 长轮询）。
 *
 * 网络异常与客户端超时一律按「仍在等待」处理，不中断登录流程
 * —— 网关层偶发 5xx 不应让用户重新扫码。
 */
async function fetchQrStatus(
  apiBaseUrl: string,
  qrcode: string,
  verifyCode?: string,
): Promise<WechatQrStatusResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), WECHAT_QR_POLL_TIMEOUT_MS);
  try {
    const response = await fetch(buildWechatQrStatusUrl(apiBaseUrl, qrcode, verifyCode), {
      method: 'GET',
      headers: buildWechatCommonHeaders(),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    return (await response.json()) as WechatQrStatusResponse;
  } catch {
    clearTimeout(timer);
    // info 超时或网络异常均视为仍在等待，保持会话继续
    return { status: 'wait' };
  }
}

/** 各会话当前对外阶段（供面板轮询展示） */
const scanStages = new Map<string, WechatScanStage>();

/** 后台轮询循环：推进会话阶段直到确认或结束 */
async function runScanLoop(sessionKey: string): Promise<void> {
  for (;;) {
    const session = scanSessions.get(sessionKey);
    if (!session || session.cancelled) {
      return;
    }

    const status = await fetchQrStatus(
      session.currentBaseUrl,
      session.qrcode,
      session.pendingVerifyCode,
    );
    // info 提交配对数字后立即清空，避免每次轮询重复携带
    if (session.pendingVerifyCode && status.status === 'wait') {
      session.pendingVerifyCode = undefined;
    }
    const transition = resolveWechatScanTransition(session, status);
    scanStages.set(sessionKey, transition.stage);

    if (transition.stage === 'confirmed' && transition.credentials) {
      scanResults.set(sessionKey, transition.credentials);
      await saveWechatAccount(transition.credentials);
      session.cancelled = true;
      aiLogger.info('[wechatBotRpc] 微信扫码登录成功');
      return;
    }

    // info 已绑定本实例：服务端不签发新凭据，视为成功结束由面板复用既有账号态
    if (transition.stage === 'already_connected') {
      scanAlreadyConnected.add(sessionKey);
      session.cancelled = true;
      aiLogger.info('[wechatBotRpc] 该微信已绑定本实例，无需重复登录');
      return;
    }

    if (transition.settled) {
      session.cancelled = true;
      return;
    }

    if (transition.redirectBaseUrl) {
      // info IDC 重定向：后续轮询改用新主机
      session.currentBaseUrl = transition.redirectBaseUrl;
      aiLogger.info(`[wechatBotRpc] 扫码重定向，轮询主机切换为 ${transition.redirectBaseUrl}`);
    }

    if (transition.needRefresh) {
      // info 二维码过期或配对码失效：自动取新码并重置有效期
      const qr = await fetchQrCode(resolveWechatScanBaseUrl(), await localTokens());
      const qrDataUrl = renderQrPngDataUrl(qr.qrcode_img_content);
      session.qrcode = qr.qrcode;
      session.qrDataUrl = qrDataUrl;
      session.startedAt = Date.now();
      session.refreshCount += 1;
      session.currentBaseUrl = resolveWechatScanBaseUrl();
    }

    // info 等待用户输入配对数字时不空转，退避到下一轮
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
}

/** 已确认「本实例已绑定」的会话（面板据此复用既有凭据） */
const scanAlreadyConnected = new Set<string>();

/** 读取本机已登录令牌（供取二维码时上报） */
async function localTokens(): Promise<string[]> {
  return collectLocalBotTokens(async () => {
    const accounts = await listWechatAccounts();
    return accounts.map((item) => ({ token: item.token }));
  });
}

/** 启动扫码 */
export async function startScan(payload: Record<string, unknown>): Promise<{
  ok: boolean;
  sessionKey?: string;
  qrDataUrl?: string;
  error?: string;
  message?: string;
}> {
  const integrationId = typeof payload.integrationId === 'string' ? payload.integrationId : '';
  try {
    // info 同一 integration 复用未过期的会话，避免重复取码
    for (const [key, session] of scanSessions) {
      if (key.startsWith(`${integrationId}:`) && isWechatScanReusable(session, Date.now())) {
        return { ok: true, sessionKey: key, qrDataUrl: session.qrDataUrl };
      }
    }

    const sessionKey = `${integrationId || 'bot'}:${randomUUID()}`;
    const qr = await fetchQrCode(resolveWechatScanBaseUrl(), await localTokens());
    const qrDataUrl = renderQrPngDataUrl(qr.qrcode_img_content);
    if (!qrDataUrl) {
      return { ok: false, error: 'qr-render-failed', message: '二维码内容超长，无法生成' };
    }
    const session = createWechatScanSession({
      sessionKey,
      qr,
      qrDataUrl,
      baseUrl: resolveWechatScanBaseUrl(),
      now: Date.now(),
    });
    scanSessions.set(sessionKey, session);
    scanStages.set(sessionKey, 'waiting');
    void runScanLoop(sessionKey);
    return { ok: true, sessionKey, qrDataUrl };
  } catch (err) {
    return {
      ok: false,
      error: 'start-failed',
      message: err instanceof Error ? err.message : String(err),
    };
  }
}

/** 提交手机端显示的配对数字 */
export async function submitVerifyCode(payload: Record<string, unknown>): Promise<{
  ok: boolean;
  message?: string;
}> {
  const sessionKey = typeof payload.sessionKey === 'string' ? payload.sessionKey : '';
  const verifyCode = typeof payload.verifyCode === 'string' ? payload.verifyCode.trim() : '';
  const session = scanSessions.get(sessionKey);
  if (!session || session.cancelled) {
    return { ok: false, message: '扫码会话已结束，请重新发起' };
  }
  if (!/^\d{1,8}$/.test(verifyCode)) {
    return { ok: false, message: '请输入手机微信显示的数字' };
  }
  session.pendingVerifyCode = verifyCode;
  scanStages.set(sessionKey, 'waiting');
  return { ok: true };
}

/** 查询扫码状态 */
export async function pollStatus(payload: Record<string, unknown>): Promise<{
  ok: boolean;
  stage: WechatScanStage | 'idle';
  qrDataUrl?: string;
  credentials?: WechatBotCredentials;
}> {
  const sessionKey = typeof payload.sessionKey === 'string' ? payload.sessionKey : '';
  const credentials = scanResults.get(sessionKey);
  if (credentials) {
    // info 凭据一次性消费，读取后清除避免重复使用
    scanResults.delete(sessionKey);
    scanSessions.delete(sessionKey);
    scanStages.delete(sessionKey);
    return { ok: true, stage: 'confirmed', credentials };
  }
  if (scanAlreadyConnected.has(sessionKey)) {
    scanAlreadyConnected.delete(sessionKey);
    scanSessions.delete(sessionKey);
    scanStages.delete(sessionKey);
    return { ok: true, stage: 'already_connected' };
  }
  const session = scanSessions.get(sessionKey);
  if (!session) {
    scanStages.delete(sessionKey);
    return { ok: false, stage: 'idle' };
  }
  if (session.cancelled) {
    scanSessions.delete(sessionKey);
    scanStages.delete(sessionKey);
    return { ok: false, stage: 'cancelled' };
  }
  return {
    ok: true,
    stage: scanStages.get(sessionKey) ?? 'waiting',
    qrDataUrl: session.qrDataUrl,
  };
}

/** 取消扫码 */
export async function cancelScan(payload: Record<string, unknown>): Promise<{ ok: boolean }> {
  const sessionKey = typeof payload.sessionKey === 'string' ? payload.sessionKey : '';
  const session = scanSessions.get(sessionKey);
  if (session) {
    session.cancelled = true;
  }
  scanSessions.delete(sessionKey);
  scanResults.delete(sessionKey);
  scanStages.delete(sessionKey);
  scanAlreadyConnected.delete(sessionKey);
  return { ok: true };
}

/** 断开登录（清除账号态） */
export async function disconnect(payload: Record<string, unknown>): Promise<{
  ok: boolean;
  message?: string;
}> {
  const botId = typeof payload.botId === 'string' ? payload.botId.trim() : '';
  if (!botId) {
    return { ok: false, message: '缺少 botId' };
  }
  try {
    await deleteWechatAccount(botId);
    return { ok: true };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err) };
  }
}

/** 列出已登录账号（供面板展示互斥提示与账号信息） */
export async function listAccounts(): Promise<{
  ok: boolean;
  accounts: Array<{ botId: string; userId: string; savedAt: string }>;
}> {
  try {
    const accounts = await listWechatAccounts();
    return {
      ok: true,
      accounts: accounts.map((item) => ({
        botId: item.botId,
        userId: item.userId,
        savedAt: item.savedAt,
      })),
    };
  } catch {
    return { ok: true, accounts: [] };
  }
}
