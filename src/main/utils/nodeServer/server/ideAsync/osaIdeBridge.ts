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

/** 指纹遍历的最大深度与条目数（防大仓库把桥拖慢） */
const FP_MAX_DEPTH = 6;
const FP_MAX_ENTRIES = 3000;
/** 指纹跳过的目录（依赖/版本库/缓存，不属于委派产出） */
const FP_SKIP = new Set(['node_modules', '.git', '.yuna', '.cache', 'coverage']);

/**
 * 工作区指纹：文件数 + 总字节 + 最新 mtime。
 * 委派启动握手用它判断「IDE 是否真的在干活」——只读任务没有新消息，但读文件不会改指纹，
 * 因此它只作为正向证据（变了就一定在干活），不变化不作为卡死依据。
 */
function workspaceFingerprint(root: string): string {
  let count = 0;
  let bytes = 0;
  let maxMtime = 0;
  let visited = 0;
  const walk = (dir: string, depth: number): void => {
    if (depth > FP_MAX_DEPTH || visited > FP_MAX_ENTRIES) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (++visited > FP_MAX_ENTRIES) return;
      if (FP_SKIP.has(e.name)) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) {
        walk(p, depth + 1);
        continue;
      }
      try {
        const s = fs.statSync(p);
        count += 1;
        bytes += s.size;
        if (s.mtimeMs > maxMtime) maxMtime = s.mtimeMs;
      } catch {
        /* 文件在遍历中被删：忽略 */
      }
    }
  };
  walk(root, 0);
  return `${count}:${bytes}:${Math.round(maxMtime)}`;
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
  /** 中止委派线程（自愈：起不来的线程先停掉，避免它在后台继续抢占同一工作区） */
  'chat.abort': async (body) => {
    const threadId = String((body.args?.[0] as Record<string, unknown> | undefined)?.threadId ?? '');
    if (!threadId) return { ok: false, error: 'invalid-payload' };
    try {
      await callChat({ action: 'chat:abort', args: [{ threadId }] });
      return { ok: true, threadId };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  },
  /**
   * 委派进度快照：assistant 消息数 / 待办数 / 会话状态 / 工作区指纹。
   * osa 侧用它做「委派启动握手」：assistant>0 或 pending>0 或指纹变化 → 线程确实跑起来了；
   * 到超时仍全为初始值 → 判为没启动，abort 后换新线程重发（自愈）。
   */
  'chat.activity': async (body) => {
    const payload = (body.args?.[0] ?? {}) as Record<string, unknown>;
    const threadId = String(payload.threadId ?? '');
    const root = normPath(String(payload.workspacePath ?? ''));
    // info 只给工作区时只回指纹（委派启动前取基线用，不需要线程）
    if (!threadId) {
      if (!root || !isExistingDir(root)) return { ok: false, error: 'workspace-not-found' };
      return { ok: true, messages: 0, assistant: 0, toolCalls: 0, pending: 0, status: null, error: null, fp: workspaceFingerprint(root) };
    }
    try {
      const [msgs, pending, session] = await Promise.all([
        callChat({ action: 'threads:messages', args: [threadId, 40] }),
        callChat({ action: 'chat:pendingInteractions', args: [threadId] }),
        callChat({ action: 'agent:getSession', args: [threadId] }),
      ]);
      // info 消息清单：assistant 条数是「模型已产出」的最直接证据
      const list = Array.isArray((msgs as { messages?: unknown[] })?.messages)
        ? ((msgs as { messages: Array<Record<string, unknown>> }).messages ?? [])
        : [];
      const assistant = list.filter((m) => m?.role === 'assistant').length;
      // info 工具活动：委派任务里 agent 的工具调用记录在 assistant 消息的 content JSON（_asyncAssistant）
      // info 的 parts[].type==='tool' 上。只读任务可能长时间没有文本产出，工具成功调用同样是「已在干活」的信号，
      // info 否则会被启动握手误判成没启动（实测：阅读密集型任务 90s 内只有 read 调用）。
      let toolCalls = 0;
      for (const m of list) {
        if (m?.role !== 'assistant') continue;
        const content = typeof m.content === 'string' ? m.content : '';
        if (!content.includes('_asyncAssistant')) continue;
        try {
          const parsed = JSON.parse(content) as { parts?: Array<{ type?: string; success?: boolean }> };
          for (const p of parsed.parts ?? []) {
            if (p?.type === 'tool' && p.success === true) toolCalls += 1;
          }
        } catch {
          /* 非委派 JSON 形态的 assistant 内容：跳过 */
        }
      }
      const pendingCount = Array.isArray((pending as { items?: unknown[] })?.items)
        ? ((pending as { items: unknown[] }).items ?? []).length
        : 0;
      // info 会话快照：取首个 agent 的 status/lastError（没有就是 null）
      const agents = (session as { session?: { agents?: Record<string, Record<string, unknown>> } })?.session?.agents;
      const first = agents ? Object.values(agents)[0] : undefined;
      return {
        ok: true,
        messages: list.length,
        assistant,
        toolCalls,
        pending: pendingCount,
        status: first?.status ?? null,
        error: first?.lastError ?? null,
        fp: root && isExistingDir(root) ? workspaceFingerprint(root) : '',
      };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  },
  /**
   * 团队任务板（Team Core 唯一权威在 IDE 侧）：args[0] = {teamId, actorId, roster, payload}
   * 动作：team.snapshot / team.list / team.get / team.update / team.stats / team.archive / team.report
   */
  'team.snapshot': (body) => handleTeamCoreBridge('team.snapshot', body),
  'team.list': (body) => handleTeamCoreBridge('team.list', body),
  'team.get': (body) => handleTeamCoreBridge('team.get', body),
  'team.update': (body) => handleTeamCoreBridge('team.update', body),
  'team.stats': (body) => handleTeamCoreBridge('team.stats', body),
  'team.archive': (body) => handleTeamCoreBridge('team.archive', body),
  'team.report': (body) => handleTeamCoreBridge('team.report', body),
  /** IDE 内置联网搜索：args[0] = {query}；复用宿主已配置的搜索链，供 SA 的 web_search 使用 */
  'web.search': async (body) => {
    const payload = (body.args?.[0] ?? {}) as Record<string, unknown>;
    const query = String(payload.query ?? '').trim();
    if (!query) {
      return { ok: false, error: 'invalid-payload' };
    }
    return runBuiltinWebTool('web__search', { query });
  },
  /** IDE 内置读网页：args[0] = {url}；供 SA 的 fetch_url 使用 */
  'web.fetch': async (body) => {
    const payload = (body.args?.[0] ?? {}) as Record<string, unknown>;
    const url = String(payload.url ?? '').trim();
    if (!url) {
      return { ok: false, error: 'invalid-payload' };
    }
    return runBuiltinWebTool('web__fetch', { urls: [url] });
  },
  /** 桥健康/能力声明 */
  'bridge.info': async () => ({ ok: true, bridge: 'osa-ide', version: 1 }),
  /** 查询常用浏览器 relay 状态：args[0] = {ensure?: boolean}；ensure 时按需拉起中继与升级扩展 */
  'browser.relayStatus': async (body) => {
    const payload = (body.args?.[0] ?? {}) as Record<string, unknown>;
    const ensure = payload.ensure !== false;
    try {
      const { readBrowserRelayStatus, resolveBrowserRelayEngineBuild } = await import(
        '../../../aiRuntime/ide/browser/browserRelayCore'
      );
      let engineVersion = '';
      if (ensure) {
        const { ensureBrowserRelayReady } = await import('./browserRelayEnsure');
        engineVersion = (await ensureBrowserRelayReady()).engineVersion;
      }
      const status = await readBrowserRelayStatus(engineVersion || undefined, {
        engineBuild: resolveBrowserRelayEngineBuild(),
      });
      return {
        ok: true,
        status: {
          service: {
            url: status.service.url,
            running: status.service.running,
            connected: status.service.connected,
          },
          extension: {
            installed: status.extension.installed,
            needsUpdate: status.extension.needsUpdate,
            needsReload: Boolean(status.extension.needsReload),
          },
          browser: {
            kind: status.browser.kind,
            label: status.browser.label,
          },
        },
      };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  },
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

/**
 * 调 IDE 主进程已注册的内置工具：返回 { ok, text }，文本原样转交 SA 模型。
 * 只在桥请求线程里懒加载工具注册表，避免桥模块加载期就拉起全部内置依赖。
 */
async function runBuiltinWebTool(
  name: string,
  input: Record<string, unknown>,
): Promise<unknown> {
  try {
    const { getToolRegistry } = await import('../../../aiRuntime/core/tools');
    const entry = getToolRegistry().getByName(name);
    if (!entry || typeof entry.tool?.execute !== 'function') {
      return { ok: false, error: 'tool-unavailable' };
    }
    const result: unknown = await entry.tool.execute(input);
    return { ok: true, text: typeof result === 'string' ? result : JSON.stringify(result) };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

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

/** 团队任务板桥：懒加载 Team Core（避免桥模块加载期就引入 electron 依赖） */
async function handleTeamCoreBridge(action: string, body: BridgeBody): Promise<unknown> {
  try {
    const { handleTeamBridgeAction } = await import('../../../aiRuntime/ide/team/teamCoreBridge');
    return await handleTeamBridgeAction(action, (body.args?.[0] ?? undefined) as Parameters<typeof handleTeamBridgeAction>[1]);
  } catch (e) {
    return { ok: false, code: 'TEAM_TASK_INVALID', error: e instanceof Error ? e.message : String(e) };
  }
}
