// info 能力工具反向主机执行器：worker 发起的内置浏览器 / CUA / 恢复请求在主进程执行
// info 执行结果带 outcome 分类，worker 路由据此区分能力不可用与真实业务失败

import { spawn } from 'node:child_process';

import {
  detectDefaultBrowser,
} from '../../../aiRuntime/ide/browser/browserRelayBrowser';
import type { BrowserRelayBrowserInfo } from '../../../../../shared/ide/browserRelay';
import { ensureV2BrowserRelayNativeHost } from '../../../aiRuntime/ide/browser/v2/actions';
import { readCapabilitySettings } from '../../../aiRuntime/ide/settings/capabilitySettingsCore';
import { isCuaAvailableForPrompt } from '../../../aiRuntime/ide/chat/cuaPromptAvailability';
import { mapBuiltinBrowserAction, BUILTIN_ACTION_CLOSE } from './builtinActionMapper';
import type { BrowserInvocationPreferences } from '../../../../../shared/ide/capabilitySettings';
import type { CapabilityToolResult } from './worker/capabilityToolTypes';
import type {
  IdeCapabilityHostInvokeFrame,
} from './protocol';

/** 恢复浏览器后的 relay 探活总时限 */
const RESTORE_PROBE_TIMEOUT_MS = 10_000;
/** 恢复探活的单次间隔 */
const RESTORE_PROBE_INTERVAL_MS = 300;
/** CUA 页面动作官方工具名 */
const CUA_PAGE_TOOL_NAME = 'cua_run_code';

/** 反向执行所需的线程上下文 */
interface CapabilityHostContext {
  /** 线程 id（官方工具作用域） */
  threadId?: string;
  /** 工作区根（代理门面作用域） */
  workspaceRoot?: string | null;
}

/** 主进程反向外发结果（ok 由客户端统一包装） */
type CapabilityHostResult = CapabilityToolResult;

/** 调用上下文注册表：调用键 → 当前执行上下文 */
const capabilityHostContexts = new Map<string, CapabilityHostContext>();

/** 测试清空注册表（生产环境按会话键覆盖写，无需主动清理） */
export function resetCapabilityHostContextsForTest(): void {
  capabilityHostContexts.clear();
}

/**
 * 登记本次能力调用的线程上下文（worker 反向帧不含线程信息）
 *
 * @param sessionKey 能力会话键
 * @param context 线程与工作区信息
 */
export function registerCapabilityHostContext(
  invocationKey: string,
  context: CapabilityHostContext,
): void {
  capabilityHostContexts.set(invocationKey, context);
}

/** 创建能力不可用结果 */
function unavailableResult(reason: string): CapabilityHostResult {
  return {
    content: [{ type: 'text', text: `浏览器能力不可用。${reason}` }],
    isError: true,
    outcome: 'unavailable',
  };
}

/** 创建能力业务错误结果 */
function businessErrorResult(error: unknown): CapabilityHostResult {
  const reason = error instanceof Error ? error.message : String(error);
  return {
    content: [{ type: 'text', text: reason }],
    isError: true,
    outcome: 'business-error',
  };
}

/**
 * 执行内置浏览器动作（Playwright 内嵌窗口）
 *
 * @param request worker 透传的浏览器动作
 * @param context 线程上下文
 * @returns 能力结果
 */
async function executeBuiltinBrowser(
  request: unknown,
  context: CapabilityHostContext,
): Promise<CapabilityHostResult> {
  const mapped = mapBuiltinBrowserAction(request);
  if (!mapped.ok) {
    return businessErrorResult(new Error(mapped.reason));
  }
  // info close 动作由独立浏览器控制中枢派发，不经 playwright 动作链路
  if (mapped.closeAction === BUILTIN_ACTION_CLOSE) {
    const { dispatchBrowserControl } = await import(
      '../../../aiRuntime/ide/browser/browserControl'
    );
    dispatchBrowserControl(context.threadId ?? 'capability-host', { type: 'closeTab' });
    return {
      content: [{ type: 'text', text: '已请求关闭当前内置浏览器标签。' }],
      outcome: 'success',
    };
  }
  const { executePlaywrightTool } = await import('../../../aiRuntime/ide/browser/playwrightTool');
  const raw = await executePlaywrightTool(
    { id: 'browser', name: 'playwright', arguments: mapped.args },
    { hostKey: context.threadId ?? 'capability-host', workspaceRoot: context.workspaceRoot ?? null },
  );
  // info 主进程禁自动化文案历史上无专用字段，按文本特征归入不可用，避免误导 worker 降级链
  if (raw.isError === true) {
    const text = typeof raw.content === 'string' ? raw.content : '';
    const reason = /YUNA_AI_BROWSER=0|禁用|disabled/i.test(text)
      ? '内置浏览器自动化已禁用'
      : '内置浏览器执行失败';
    if (reason === '内置浏览器自动化已禁用') {
      return unavailableResult(reason);
    }
    return {
      content: [{ type: 'text', text: raw.content }],
      isError: true,
      outcome: 'business-error',
    };
  }
  // info playwright 主进程结果 content 为字符串，能力协议要求统一文本块数组
  return {
    content: [{ type: 'text', text: raw.content }],
    outcome: 'success',
  };
}

/** 解析 CUA 当前是否可用（开关 + provider 就绪） */
async function resolveCuaAvailability(): Promise<boolean> {
  const { readHostRowConfig } = await import(
    '../../../aiRuntime/ide/plugins/cordis/hostRowConfigStore'
  );
  const enabled = readHostRowConfig('ui-cua')?.enabled === true;
  if (!enabled) return false;
  const { getRootCtx } = await import('../../../aiRuntime/ide/plugins/cordis/cordisRuntime');
  return isCuaAvailableForPrompt({ uiCuaEnabled: enabled, providerReady: getRootCtx()?.get('computerUse') });
}

/**
 * 执行 CUA 页面动作（官方工具唯一执行入口）
 *
 * @param request worker 透传的浏览器动作
 * @param context 线程上下文
 * @returns 能力结果
 */
async function executeCuaBrowser(
  request: unknown,
  context: CapabilityHostContext,
): Promise<CapabilityHostResult> {
  if (!(await resolveCuaAvailability())) {
    return unavailableResult('CUA 未启用或服务未就绪');
  }
  const { runOfficialToolCall } = await import(
    '../../../aiRuntime/ide/plugins/cordis/services/cordisOfficialToolBridge'
  );
  const { getDshAgentFacade } = await import(
    '../../../aiRuntime/ide/plugins/cordis/services/dshSessionCompat'
  );
  if (!context.threadId) {
    return unavailableResult('CUA 缺少线程作用域');
  }
  const outcome = await runOfficialToolCall({
    name: CUA_PAGE_TOOL_NAME,
    args: request,
    callId: `capability-cua-${Date.now()}`,
    agent: getDshAgentFacade(context.threadId, context.workspaceRoot ?? null),
    threadId: context.threadId,
  });
  if (outcome.isError) {
    return businessErrorResult(outcome.errorMessage ?? 'CUA 执行失败');
  }
  const text = outcome.content
    .map((block) => (block.type === 'text' ? block.text : ''))
    .filter((item) => item.length > 0)
    .join('\n');
  return {
    content: [{ type: 'text', text: text || 'CUA 动作完成。' }],
    outcome: 'success',
  };
}

/** 读取指定浏览器可执行文件；auto 未识别或指定浏览器缺失时返回空 */
async function resolvePreferredBrowserExecutable(
  preference: BrowserInvocationPreferences['relayBrowser'],
): Promise<BrowserRelayBrowserInfo | undefined> {
  const browser = await detectDefaultBrowser(preference);
  return typeof browser.exePath === 'string' && browser.exePath.length > 0 ? browser : undefined;
}

/** 有界等待 relay 探活连接 */
async function waitForRelayConnection(): Promise<boolean> {
  const deadline = Date.now() + RESTORE_PROBE_TIMEOUT_MS;
  const { probeYunaBrowserRelay } = await import('./worker/browserRelayHost');
  while (Date.now() < deadline) {
    try {
      if ((await probeYunaBrowserRelay()).connected) {
        return true;
      }
    } catch {
      // info 扩展尚未握手时探活异常按未连接继续等待
    }
    await new Promise((resolve) => setTimeout(resolve, RESTORE_PROBE_INTERVAL_MS));
  }
  return false;
}

/**
 * 自动启动用户首选浏览器并等待 relay 恢复
 *
 * @param preferences 浏览器偏好快照
 * @returns 能力结果
 */
async function restorePreferredBrowser(
  preferences: BrowserInvocationPreferences | undefined,
): Promise<CapabilityHostResult> {
  const settings = readCapabilitySettings();
  const requested = preferences?.relayBrowser ?? settings.relayBrowser ?? 'auto';
  const browser = await resolvePreferredBrowserExecutable(requested);
  if (!browser) {
    return unavailableResult('未找到所选浏览器，已按内置浏览器继续');
  }
  const executable = browser.exePath;
  if (typeof executable !== 'string' || executable.length === 0) {
    return unavailableResult('未找到所选浏览器，已按内置浏览器继续');
  }
  const extensionsPage = browser.extensionsUrl;
  if (typeof extensionsPage !== 'string' || extensionsPage.length === 0) {
    return unavailableResult('未找到所选浏览器扩展管理页，已按内置浏览器继续');
  }
  const child = spawn(executable, [extensionsPage], {
    detached: true,
    stdio: 'ignore',
    windowsHide: false,
  });
  child.unref();
  try {
    await ensureV2BrowserRelayNativeHost();
  } catch {
    // info 原生主机自愈失败不阻断扩展握手重试
  }
  return (await waitForRelayConnection())
    ? { content: [{ type: 'text', text: '外部浏览器中继已恢复。' }], outcome: 'success' }
    : unavailableResult('外部浏览器中继未在时限内恢复');
}

/**
 * 处理 worker 发起的反向主机请求
 *
 * @param frame 反向请求帧
 * @returns 能力结果（异常由客户端包装为失败应答）
 */
export async function handleCapabilityHostInvoke(
  frame: IdeCapabilityHostInvokeFrame,
): Promise<CapabilityHostResult> {
  const executionContext = capabilityHostContexts.get(frame.sessionKey);
  if (!executionContext) {
    throw new Error('主机执行上下文未登记');
  }
  if (frame.target === 'builtin') {
    return executeBuiltinBrowser(frame.request, executionContext);
  }
  if (frame.target === 'cua') {
    return executeCuaBrowser(frame.request, executionContext);
  }
  return restorePreferredBrowser(frame.preferences);
}

/** 安装单槽反向处理器（worker 客户端只允许一个处理器，重复安装覆盖旧处理器） */
export async function installCapabilityHostExecutor(): Promise<() => void> {
  const { getIdeToolWorkerClient } = await import('./IdeToolWorkerClient');
  return getIdeToolWorkerClient().onHostInvoke(async (frame) => handleCapabilityHostInvoke(frame));
}
