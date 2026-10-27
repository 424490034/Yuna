// info 终端域聊天路由：featureType=terminal 且 mode=claude/opencode 走 yuna ACP，其余保持 ide 轮次
// info 事件经 terminalAcpBridge 回灌 chat:send 既有流事件契约（不新增渲染通道）

import { CodeCli } from '../../../../../shared/types/codeCli';
import type { FeatureContext, FeatureType } from './featureEnvelope';

/** 可路由到 ACP 的终端模式 */
export type TerminalAcpMode = 'claude' | 'opencode';

/** 终端聊天引擎决策 */
export type TerminalChatRoute =
  | { engine: 'acp'; mode: TerminalAcpMode; cliId: CodeCli }
  | { engine: 'ide' };

/** 终端模式 → ACP CLI 标识（复用编码 CLI preset 键） */
const MODE_TO_CLI: Record<TerminalAcpMode, CodeCli> = {
  claude: CodeCli.CLAUDE_CODE,
  opencode: CodeCli.OPEN_CODE,
};

/** 终端 ACP 回合启动参数 */
export interface TerminalAcpStartParams {
  // info yuna 会话线程（同时作为 ACP 会话键）
  threadId: string;
  // info 发起窗口（事件回流目标）
  yunaWinId: string;
  // info 终端工作模式
  mode: TerminalAcpMode;
  // info 用户消息正文
  text: string;
  // info 工作目录（信封 cwd 优先，缺省由 ACP 层兜底）
  cwd?: string;
}

/** 终端 ACP 回合依赖（生产懒加载；测试注入替身） */
export interface TerminalAcpTurnDeps {
  // info 用户消息落库（返回 false 表示线程不存在）
  persistUserMessage: (params: { threadId: string; text: string; cliId: CodeCli }) => boolean;
  // info 确保会话并派发首包（启动失败 reject）
  runTurn: (params: { threadId: string; cliId: CodeCli; text: string; cwd?: string }) => Promise<void>;
  // info 登记事件桥接回合（ACP 事件映射数据源）
  trackTurn: (params: { threadId: string; yunaWinId: string; cliId: CodeCli }) => void;
  // info 注销事件桥接回合（返回是否存在；已收敛时 false）
  forgetTurn: (threadId: string) => boolean;
  // info 回合启动失败上报（沿用 chat:send error 事件契约）
  emitError: (params: { threadId: string; yunaWinId: string; code: string; message: string }) => void;
}

/** 活跃终端 ACP 回合（threadId → CLI；chat:abort / 队列齐活判定数据源） */
const activeTurns = new Map<string, CodeCli>();

/**
 * 单回合最长占用（毫秒）：ACP 终态事件缺失时的兜底释放，防线程永久 chat-in-flight。
 * 取 2 小时：远大于常规编码任务时长，避免误杀长任务。
 */
export const TERMINAL_ACP_TURN_TIMEOUT_MS = 2 * 60 * 60_000;

/** 解析终端聊天引擎（缺失/非法/非终端 → ide 轮次） */
export function resolveTerminalChatRoute(
  featureType?: FeatureType,
  featureContext?: FeatureContext,
): TerminalChatRoute {
  if (featureType !== 'terminal') {
    return { engine: 'ide' };
  }
  const mode = featureContext?.mode;
  if (mode === 'claude' || mode === 'opencode') {
    return { engine: 'acp', mode, cliId: MODE_TO_CLI[mode] };
  }
  return { engine: 'ide' };
}

/** 终端 ACP 回合是否进行中 */
export function isTerminalAcpTurnActive(threadId: string): boolean {
  return activeTurns.has(threadId);
}

/** 清除终端 ACP 回合标记（桥接收到终态事件时调用） */
export function clearTerminalAcpTurn(threadId: string): void {
  activeTurns.delete(threadId);
}

/**
 * 启动终端 ACP 回合：立即返回，握手与首包在后台执行。
 * 会话复用 yuna threadId（同一线程 1:1 对应一个 ACP 会话）；启动失败经 error 事件显式上报。
 * 同一线程的 ACP 会话 cwd 在首次建连时锁定（终端 cwd 变更不迁移会话，需新建线程或关闭会话）。
 */
export function startTerminalAcpChat(
  params: TerminalAcpStartParams,
  deps?: TerminalAcpTurnDeps,
): { ok: true } | { ok: false; error: string } {
  if (activeTurns.has(params.threadId)) {
    return { ok: false, error: 'chat-in-flight' };
  }
  const resolved = deps ?? resolveProdDeps();
  const cliId = MODE_TO_CLI[params.mode];
  // info 用户消息先行落库（与 ACP 原生发送落库同形）；线程缺失直接拒绝
  const persisted = resolved.persistUserMessage({
    threadId: params.threadId,
    text: params.text,
    cliId,
  });
  if (!persisted) {
    return { ok: false, error: 'thread-not-found' };
  }
  activeTurns.set(params.threadId, cliId);
  // info 事件桥接先登记：握手/首包/权限事件都要能被映射回 chat 事件契约
  resolved.trackTurn({ threadId: params.threadId, yunaWinId: params.yunaWinId, cliId });
  // info 终态兜底：回合 promise 收敛或超时后强制释放占用（防终态事件缺失永久 chat-in-flight）
  const timer = setTimeout(() => {
    // info 超时视为异常长回合：先停止 ACP 回合（cancel + 3s 升级 kill），再释放占用
    stopTerminalAcpChat(params.threadId);
    const stillTracked = resolved.forgetTurn(params.threadId);
    activeTurns.delete(params.threadId);
    if (stillTracked) {
      resolved.emitError({
        threadId: params.threadId,
        yunaWinId: params.yunaWinId,
        code: 'terminal-acp-turn-timeout',
        message: '编码 CLI 回合超时，已释放会话占用（可重新发送）',
      });
    }
  }, TERMINAL_ACP_TURN_TIMEOUT_MS);
  timer.unref?.();
  void resolved
    .runTurn({
      threadId: params.threadId,
      cliId,
      text: params.text,
      ...(params.cwd ? { cwd: params.cwd } : {}),
    })
    .then(() => {
      clearTimeout(timer);
      // info 回合 promise 收敛但终态事件缺失：清理占用并显式提示（不静默卡住）
      const stillTracked = resolved.forgetTurn(params.threadId);
      activeTurns.delete(params.threadId);
      if (stillTracked) {
        resolved.emitError({
          threadId: params.threadId,
          yunaWinId: params.yunaWinId,
          code: 'terminal-acp-turn-ended',
          message: '编码 CLI 回合已结束但未收到终结事件，请刷新会话',
        });
      }
    })
    .catch((error: unknown) => {
      clearTimeout(timer);
      // info 启动失败：桥已推出终态错误时不再重复推送
      const stillTracked = resolved.forgetTurn(params.threadId);
      activeTurns.delete(params.threadId);
      if (stillTracked) {
        resolved.emitError({
          threadId: params.threadId,
          yunaWinId: params.yunaWinId,
          ...describeTerminalAcpFailure(error),
        });
      }
    });
  return { ok: true };
}

/** 停止终端 ACP 回合（chat:abort；中止后终态映射为 done，不弹错误气泡） */
export function stopTerminalAcpChat(threadId: string): boolean {
  if (!activeTurns.has(threadId)) {
    return false;
  }
  // info 懒加载：避免路由模块加载期建立 ACP 进程依赖链
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const bridge = require('./terminalAcpBridge') as typeof import('./terminalAcpBridge');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const acp = require('../ai/codeCliAcp') as typeof import('../ai/codeCliAcp');
  bridge.markTerminalAcpAborted(threadId);
  acp.acpStopTerminal(threadId);
  return true;
}

/** 会话/线程关闭联动：释放回合状态、桥接状态与 ACP 进程，并清除终端路由标记 */
export function closeTerminalAcpSession(threadId: string): void {
  activeTurns.delete(threadId);
  // info 懒加载：避免路由模块加载期建立 ACP 进程依赖链
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const bridge = require('./terminalAcpBridge') as typeof import('./terminalAcpBridge');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const acp = require('../ai/codeCliAcp') as typeof import('../ai/codeCliAcp');
  bridge.forgetTerminalAcpTurn(threadId);
  void acp.acpCloseTerminal(threadId).catch(() => undefined);
}

/** ACP 启动失败分类（未安装/未认证/其它），错误显式上报不静默回退 */
export function describeTerminalAcpFailure(error: unknown): { code: string; message: string } {
  const errorKind =
    error && typeof error === 'object' && 'errorKind' in error
      ? String((error as { errorKind?: unknown }).errorKind ?? '')
      : '';
  const raw = error instanceof Error ? error.message : String(error);
  if (errorKind === 'not_installed' || /not.?installed|ENOENT|not recognized|no such file|未安装/i.test(raw)) {
    return { code: 'terminal-acp-unavailable', message: `编码 CLI 未安装或不可用：${raw}` };
  }
  if (errorKind === 'auth_required' || /auth/i.test(raw)) {
    return { code: 'terminal-acp-auth-required', message: `编码 CLI 未认证或凭证失效：${raw}` };
  }
  return { code: 'terminal-acp-start-failed', message: `编码 CLI 会话启动失败：${raw}` };
}

/** 生产依赖：懒加载 ACP 适配层与事件桥（不建立模块加载期依赖链） */
function resolveProdDeps(): TerminalAcpTurnDeps {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const bridge = require('./terminalAcpBridge') as typeof import('./terminalAcpBridge');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const acp = require('../ai/codeCliAcp') as typeof import('../ai/codeCliAcp');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const chat = require('./chatRpc') as typeof import('./chatRpc');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const ideChat = require('../../../aiRuntime/ide/chat/ideChatService') as typeof import('../../../aiRuntime/ide/chat/ideChatService');
  bridge.registerTerminalAcpEventBridge();
  return {
    persistUserMessage: ({ threadId, text, cliId }) =>
      chat.appendIdeAcpUserMessage(threadId, text, cliId) !== null,
    runTurn: async ({ threadId, cliId, text, cwd }) => {
      // info 终端路由线程不写渲染层可见 binding：终端面板继续消费 chat:send 事件契约
      acp.markTerminalRoutedThread(threadId);
      await acp.acpEnsureTerminalSession(threadId, cliId, cwd);
      // info 握手期间用户已停止：直接收敛回合，不再派发首包
      if (bridge.isTerminalAcpAborted(threadId)) {
        bridge.settleTerminalAcpAborted(threadId);
        return;
      }
      // info 回合 promise 随终态收敛：启动前失败在此上抛，回合内失败已由 turn_finished 承载
      await acp.acpPromptTerminal(threadId, text);
    },
    trackTurn: (params) => {
      bridge.registerTerminalAcpEventBridge();
      bridge.trackTerminalAcpTurn(params);
    },
    forgetTurn: (threadId) => bridge.forgetTerminalAcpTurn(threadId),
    emitError: ({ threadId, yunaWinId, code, message }) => {
      ideChat.pushIdeChatEvent(yunaWinId, {
        type: 'error',
        threadId,
        message,
        errorCode: code,
        retryable: false,
      });
    },
  };
}
