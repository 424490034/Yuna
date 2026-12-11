/**
 * osaIdeBridge — Super Agent（osa-server）↔ IDE 能力桥（nodeServer 侧）
 *
 * 职责：
 * 1. 校验桥令牌（宿主 spawn osa-server 时经 OSA_IDE_BRIDGE_TOKEN 注入，双方共享同值）。
 * 2. 按工作区路径路由到 IDE 现有 chat RPC（threads:createScoped / chat:send / agent:wait /
 *    threads:messages / chat:pendingInteractions / agent:toolApprovalRespond）。
 * 3. 路径前置校验：绑定的目录必须存在，杜绝 chatRpc 的「路径失效静默回落全局根」风险。
 *
 * 说明：
 * - 委派线程不带 yunaWinId：工作区按显式路径解析（threads:createScoped 的 scopeRoot），
 *   不挂任何窗口；审批事件以 yunaWinId 为空丢弃，由 SA 桥轮询 pendingInteractions 领走（P2 做 SA 优先）。
 * - token 为空 = 桥未启用（老宿主）：所有请求 503，osa 侧报「IDE 桥未连接」。
 */

import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { runChatRpcAction } from './chatRpc';

/** 宿主与 osa-server 共享的桥令牌；空 = 未启用 */
let bridgeToken = '';

/** 生成新令牌（宿主启动 osa-server 前调用一次） */
export function newIdeBridgeToken(): string {
  bridgeToken = crypto.randomBytes(24).toString('hex');
  return bridgeToken;
}

/** 当前令牌（osaServerHost 注入用） */
export function ideBridgeToken(): string {
  return bridgeToken;
}

/** 桥入参形状（POST JSON：{action, args}） */
interface BridgeBody {
  action?: string;
  args?: unknown[];
}

/** 包一层 chat RPC 调用：yunaWinId 传空串（桥调用不挂窗口），统一异常与 {ok:false} 透传 */
async function callChat(body: BridgeBody): Promise<unknown> {
  return runChatRpcAction(String(body.action ?? ''), Array.isArray(body.args) ? body.args : [], '');
}

/** 路径归一化（与 osa 侧 normalize_path 同口径：统一反斜杠、去尾、盘符大写） */
function normPath(p: string): string {
  const s = String(p || '').trim().replace(/\//g, '\\').replace(/[\\/]+$/, '');
  return s.length >= 2 && s.charCodeAt(1) === 58 /* ':' */ ? s[0].toUpperCase() + s.slice(1) : s;
}

/** 路径校验：必须是存在的目录（杜绝静默回落到全局根） */
function isExistingDir(p: string): boolean {
  try {
    return path.isAbsolute(p) && fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

/**
 * 委派前确保存在 IDE 窗口：用户关闭 IDE 后由 SA 发起委派时自行拉起，
 * 让用户能观察 agent 在该工作区里的执行过程（已有窗口则复用置前，不改变视图状态）。
 */
async function ensureIdeWindow(): Promise<void> {
  try {
    const { getIdeWin, openIdeWin } = await import('../../../routerWin/ide/win');
    if (!getIdeWin()) {
      openIdeWin({ jump: { target: 'ide' } });
    }
  } catch {
    /* 窗口拉起失败不阻塞委派（线程本身无窗口依赖） */
  }
}

const handlers: Record<string, (body: BridgeBody) => Promise<unknown>> = {
  /** 委派建线程：args[0] = {workspacePath, botName?}；返回 {ok, id, title} */
  'chat.createThread': async (body) => {
    const p = normPath(String((body.args?.[0] as Record<string, unknown>)?.workspacePath ?? ''));
    if (!isExistingDir(p)) {
      return { ok: false, error: 'workspace-not-found', path: p };
    }
    await ensureIdeWindow();
    const r = await callChat({ action: 'threads:createScoped', args: [p] });
    return r;
  },
  /** 委派发消息：args[0] = {threadId, text, modelId?}；打 osa 标记（暂停豁免 + IDE 侧只读观察） */
  'chat.send': async (body) => {
    const payload = (body.args?.[0] ?? {}) as Record<string, unknown>;
    if (!String(payload.threadId || '').trim() || !String(payload.text || '').trim()) {
      return { ok: false, error: 'invalid-payload' };
    }
    return callChat({ action: 'chat:send', args: [{ ...payload, osa: true }] });
  },
  /** 等待完成：args[0] = {threadId, timeoutMs?}；透传 agent:wait（agentIds=[threadId]） */
  'chat.wait': async (body) => {
    const payload = (body.args?.[0] ?? {}) as Record<string, unknown>;
    const threadId = String(payload.threadId || '');
    if (!threadId) return { ok: false, error: 'invalid-payload' };
    const timeoutMs = Math.min(Math.max(Number(payload.timeoutMs) || 30_000, 1_000), 120_000);
    return callChat({ action: 'agent:wait', args: [{ threadId, agentIds: [threadId], timeoutMs }] });
  },
  /** 取消息：args[0] = {threadId, limit?}；透传 threads:messages */
  'chat.messages': async (body) => {
    const payload = (body.args?.[0] ?? {}) as Record<string, unknown>;
    const threadId = String(payload.threadId || '');
    if (!threadId) return { ok: false, error: 'invalid-payload' };
    const limit = Math.min(Math.max(Number(payload.limit) || 40, 1), 200);
    return callChat({ action: 'threads:messages', args: [threadId, limit] });
  },
  /** 待审批/提问：args[0] = {threadId}；透传 chat:pendingInteractions */
  'chat.pending': async (body) => {
    const payload = (body.args?.[0] ?? {}) as Record<string, unknown>;
    const threadId = String(payload.threadId || '');
    if (!threadId) return { ok: false, error: 'invalid-payload' };
    return callChat({ action: 'chat:pendingInteractions', args: [threadId] });
  },
  /** 应答审批：args[0] = {approvalId, approved, scope?}；透传 agent:toolApprovalRespond */
  'chat.approve': async (body) => {
    const payload = (body.args?.[0] ?? {}) as Record<string, unknown>;
    if (!String(payload.approvalId || '')) return { ok: false, error: 'invalid-payload' };
    return callChat({ action: 'agent:toolApprovalRespond', args: [payload] });
  },
  /** 恢复决策（连续失败上限门）：args[0] = {recoveryId, action: continue|stop|hint, hint?}；透传 agent:mistakeLimitRespond */
  'chat.recover': async (body) => {
    const payload = (body.args?.[0] ?? {}) as Record<string, unknown>;
    if (!String(payload.recoveryId || '')) return { ok: false, error: 'invalid-payload' };
    return callChat({ action: 'agent:mistakeLimitRespond', args: [payload] });
  },
  /** 桥健康/能力声明 */
  'bridge.info': async () => ({ ok: true, bridge: 'osa-ide', version: 1 }),
  /** 拉起 IDE 窗口（osa 委派时 IDE 未开的自愈路径；宿主活着即可执行） */
  'ide.launch': async () => {
    try {
      const { openIdeWin } = await import('../../../routerWin/ide/win');
      openIdeWin({ jump: { target: 'ide' } });
      return { ok: true, launched: true };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  },
};

/** 注册桥路由（挂在 /osa-bridge 下；独立于 /api 的 localNetworkCheck） */
export function osaIdeBridgeMiddleware(): express.RequestHandler {
  return async (req: express.Request, res: express.Response) => {
    if (!bridgeToken) {
      res.status(503).json({ ok: false, error: 'bridge-disabled' });
      return;
    }
    // info 令牌常量时间比较，防时序侧信道
    const got = String(req.headers['x-osa-bridge'] ?? '');
    const ok =
      got.length === bridgeToken.length &&
      crypto.timingSafeEqual(Buffer.from(got), Buffer.from(bridgeToken));
    if (!ok) {
      res.status(401).json({ ok: false, error: 'bad-token' });
      return;
    }
    const action = String((req.body as BridgeBody)?.action ?? '');
    const handler = handlers[action];
    if (!handler) {
      res.status(404).json({ ok: false, error: 'no-such-action', action });
      return;
    }
    try {
      res.json(await handler((req.body ?? {}) as BridgeBody));
    } catch (e) {
      res.status(500).json({ ok: false, error: (e as Error).message });
    }
  };
}
