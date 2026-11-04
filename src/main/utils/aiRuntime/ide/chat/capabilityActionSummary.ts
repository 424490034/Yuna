// info 能力动作可读摘要（主进程侧）：审批卡展示完整动作链与关键风险入参
// info 桌面 / 浏览器方法链按逐步语义拼接（定位窗口 → 输入文本），避免只读档文案掩盖真实写操作
// info 关键风险入参（启动程序、启动参数、接管既有调试端点、接管用户浏览器、本地文件访问、忽略证书错误）一并展示

import {
  BROWSER_ACTION_LABELS,
  chainActionLabels,
  DESKTOP_ACTION_LABELS,
  SUMMARY_PATH_LIMIT,
  SUMMARY_TEXT_LIMIT,
  truncateSummaryText,
} from './capabilityActionLabels';
// info 桌面脚本只读标记的入参事实判定（仅用于文案标注，不参与审批分档）
import { isReadOnlyComputerRunRequest } from '../../../ai/tools/ide/computerActionPolicy';

/** 能力调用参数视图（只读取已知字段，未知字段一律忽略） */
export interface CapabilityActionParams {
  /** 动作名（open / close / run / call / tabs / capabilities） */
  action?: unknown;
  /** 目标网址 */
  url?: unknown;
  /** 标签页名 */
  name?: unknown;
  /** 脚本源码 */
  code?: unknown;
  /** 函数字面量 */
  fn?: unknown;
  /** 只读标记（run 动作的观察类开关） */
  read_only?: unknown;
  /** 方法链（每步为 { method, args }） */
  chain?: unknown;
  /** console/errors 捕获条数上限 */
  limit?: unknown;
  /** 浏览器应用模式子参数 */
  app?: unknown;
  /** 允许读取本地文件 */
  allow_file_access?: unknown;
  /** 忽略 HTTPS 证书错误 */
  ignore_https_errors?: unknown;
}

/** 浏览器应用模式子参数视图 */
interface BrowserAppParams {
  /** 待启动的可执行文件路径 */
  path?: unknown;
  /** 启动参数 */
  args?: unknown;
  /** 既有 CDP 调试端点 */
  cdp_url?: unknown;
  /** 是否经 relay 驱动用户自己的浏览器 */
  relay?: unknown;
}

/** 读取浏览器应用模式子参数（非法结构返回空对象） */
function readBrowserAppParams(view: CapabilityActionParams): BrowserAppParams {
  const app = view.app;
  if (!app || typeof app !== 'object' || Array.isArray(app)) {
    return {};
  }
  return app as BrowserAppParams;
}

/** 生成浏览器打开页的关键风险入参提示（逐项类型守卫，非法入参一律忽略） */
function browserOpenRiskNotes(view: CapabilityActionParams): string[] {
  const notes: string[] = [];
  const app = readBrowserAppParams(view);
  if (typeof app.path === 'string' && app.path) {
    notes.push(`启动应用 ${truncateSummaryText(app.path, SUMMARY_PATH_LIMIT)}`);
  }
  if (Array.isArray(app.args)) {
    const args = app.args.filter((item): item is string => typeof item === 'string' && item.length > 0);
    if (args.length > 0) {
      notes.push(`启动参数 ${truncateSummaryText(args.join(' '), SUMMARY_PATH_LIMIT)}`);
    }
  }
  if (typeof app.cdp_url === 'string' && app.cdp_url) {
    notes.push(`接管既有调试端点 ${truncateSummaryText(app.cdp_url, SUMMARY_PATH_LIMIT)}`);
  }
  if (app.relay === true) {
    notes.push('接管用户自己的浏览器');
  }
  if (view.allow_file_access === true) {
    notes.push('允许读取本地文件');
  }
  if (view.ignore_https_errors === true) {
    notes.push('忽略 HTTPS 证书错误');
  }
  return notes;
}

/** 生成脚本源码提示（run 动作的可执行内容） */
function scriptSourceNote(view: CapabilityActionParams): string {
  const source =
    typeof view.code === 'string' && view.code ? view.code : typeof view.fn === 'string' ? view.fn : '';
  if (!source) {
    return '';
  }
  const flat = source.replace(/\s+/g, ' ').trim();
  return `脚本「${truncateSummaryText(flat, SUMMARY_TEXT_LIMIT)}」`;
}

/** 拼接摘要片段（中文分号连接，忽略空片段） */
function joinSummary(segments: string[]): string {
  return segments.filter((segment) => segment.length > 0).join('；');
}

/** 生成桌面能力调用的可读动作摘要 */
function describeComputerAction(view: CapabilityActionParams, action: string): string {
  if (action === 'call') {
    return chainActionLabels({
      chain: view.chain,
      labels: DESKTOP_ACTION_LABELS,
      fallback: '执行桌面动作',
    });
  }
  if (action === 'run') {
    // info 模型自述的只读标记不构成审批豁免，文案不得把它呈现为已生效的能力限制
    const segments = ['执行桌面脚本'];
    if (isReadOnlyComputerRunRequest(view)) {
      segments.push('模型声明只读约束（不构成审批豁免）');
    }
    return joinSummary([...segments, scriptSourceNote(view)]);
  }
  if (action === 'close') {
    return '关闭桌面会话';
  }
  return '读取桌面能力';
}

/** 生成浏览器能力调用的可读动作摘要 */
function describeBrowserAction(view: CapabilityActionParams, action: string): string {
  if (action === 'open') {
    const url = typeof view.url === 'string' ? view.url : '';
    const base = url ? `打开网页 ${truncateSummaryText(url, SUMMARY_PATH_LIMIT)}` : '打开网页';
    return joinSummary([base, ...browserOpenRiskNotes(view)]);
  }
  if (action === 'call') {
    return chainActionLabels({
      chain: view.chain,
      labels: BROWSER_ACTION_LABELS,
      fallback: '执行浏览器动作',
    });
  }
  if (action === 'run') {
    return joinSummary(['执行页面脚本', scriptSourceNote(view)]);
  }
  if (action === 'close') {
    return '关闭浏览器标签页';
  }
  if (action === 'console') {
    return joinSummary(['读取页面控制台消息', captureLimitNote(view)]);
  }
  if (action === 'errors') {
    return joinSummary(['读取页面错误与失败请求', captureLimitNote(view)]);
  }
  return '列举浏览器标签页';
}

/** 生成捕获条数上限提示（仅显式传入时展示） */
function captureLimitNote(view: CapabilityActionParams): string {
  return typeof view.limit === 'number' && Number.isFinite(view.limit) && view.limit > 0
    ? `上限 ${view.limit} 条`
    : '';
}

/**
 * 生成能力调用的可读动作摘要（供审批卡展示，避免只显示原始工具名）。
 * 桌面 / 浏览器方法链按逐步语义拼接，关键风险入参一并展示，未知方法按执行类呈现。
 */
export function describeCapabilityAction(toolName: string, params: unknown): string {
  const view = (params ?? {}) as CapabilityActionParams;
  const action = typeof view.action === 'string' ? view.action : '';
  if (toolName === 'computer') {
    return describeComputerAction(view, action);
  }
  if (toolName === 'browser') {
    return describeBrowserAction(view, action);
  }
  return `执行 ${toolName} 动作`;
}
