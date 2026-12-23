// info Playwright Agent 工具实现：通过 CDP 桥接驱动独立浏览器的 webview，
// info 配合人形光标 + 拟人化时序，让 AI 自动化测试在用户眼前可视化执行
// info 该模块是工具层入口，与 browserControl 中枢驱动的 browser_control 工具平级

import * as fs from "node:fs";
import * as path from "node:path";
import * as os from "node:os";
import type { BrowserContext, Locator, Page } from "playwright-core";
import { acquirePageForHost, getPlaywrightStatus } from "./playwrightBridge";
import { ensureYunaBrowserWindowReady, normalizeBrowserSeedUrl } from "./browserEnsure";
import {
  ensurePageDialogHub,
  isDialogPendingInfo,
  peekQueuedDialog,
  raceActionWithDialog,
  takeQueuedDialog,
} from "./pageDialogQueue";
import {
  fillFormFields,
  resolveFormFillEntries,
  submitForm,
  summarizeForms,
} from "./browserForms";
import { listPageDialogs, pageDialogNotice } from "./browserPageDialogs";
import { clickMenuPath, scanMenuPath } from "./browserMenuPath";
import {
  humanClick,
  humanClickAt,
  humanHover,
  humanMouseMove,
  humanPressKey,
  humanScroll,
  humanType,
  resolveBrowserPointerPoint,
} from "./humanizedActions";
import {
  getBrowserPointerSpace,
  type BrowserPointerPoint,
} from "./browserPointerSpace";
import {
  prepareBrowserScreenshot,
  type BrowserScreenshotFormat,
} from "./browserSurfaceCapture";
import {
  BROWSER_AX_DEFAULT_MAX_CHARS,
  resolveBrowserAxBudget,
  serializeBrowserAxTree,
  type BrowserAxBudgetInput,
  type BrowserAxNode,
  type BrowserAxSnapshotBudget,
} from "./browserAxSnapshot";
import {
  formatA11ySummary,
  normalizeA11yResult,
} from "./browserA11yAudit";
import {
  buildBrowserClickScript,
  buildBrowserInputScript,
} from "../../../../../shared/browser/browserPageOpsScript";
import {
  executeInBrowserFrame,
  listBrowserFrames,
  resolveBrowserMainFrame,
} from "./browserFrameTree";
import {
  BrowserReadTimeoutError,
  currentBrowserReadSignal,
  remainingBrowserReadMs,
  runWithBrowserReadBudget,
  withBrowserReadTimeout,
} from "./browserReadBudget";
import {
  parseBrowserExpectSpec,
  waitForBrowserExpect,
  type BrowserExpectSnapshot,
  type BrowserExpectSpec,
} from "./browserActExpect";
import {
  clearBrowserTargetQuarantine,
  getBrowserTargetQuarantineReason,
  runBrowserQuickRead,
} from "./browserQuickRead";

/** Playwright 工具调用载荷 */
export type PlaywrightToolCall = {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
};

/** Playwright 工具执行结果 */
export type PlaywrightToolResult = {
  toolCallId: string;
  name: string;
  content: string;
  isError: boolean;
};

/** 工具执行上下文：宿主 key + 工作区根（截图落盘用） */
export type PlaywrightToolContext = {
  hostKey: string;
  workspaceRoot: string | null;
  /** 真实页面提供器（验收/嵌套进程复用已连接的真实 Playwright 页面） */
  pageProvider?: () => Promise<{
    page: Page;
    context: BrowserContext;
    webContentsId: number;
  }>;
};

/** 工具支持的 action 全集（chat 层 schema 枚举应与此保持同口径） */
export const PLAYWRIGHT_TOOL_ACTIONS = [
  "status",
  "navigate",
  "reload",
  "click",
  "click_at",
  "mouse_move",
  "hover",
  "fill",
  "press_key",
  "scroll",
  "wait_for",
  "evaluate",
  "snapshot",
  "audit",
  "screenshot",
  "assert",
  "act",
  "drag",
  "dialog",
  "frame_list",
  "form",
  "form_fill",
  "page_dialogs",
  "menu_path",
  "menu_click",
] as const;

/** act 可嵌套执行的动作（执行后按 expect 校验真实 DOM/URL） */
export const PLAYWRIGHT_ACT_INNER_ACTIONS = [
  "navigate",
  "reload",
  "click",
  "click_at",
  "mouse_move",
  "hover",
  "fill",
  "press_key",
  "scroll",
  "wait_for",
] as const;

/** 元素定位选项（多选一；均缺省时视为无效定位） */
type ResolveLocatorOpts = {
  role?: string;
  roleName?: string;
  roleExact?: boolean;
  text?: string;
  textExact?: boolean;
  label?: string;
  placeholder?: string;
  testId?: string;
  selector?: string;
  nth?: number;
};

/** 按 opts 优先级构造 Playwright Locator（role > testId > label > placeholder > text > selector） */
function pickLocator(page: Page, opts: ResolveLocatorOpts): Locator {
  let loc: Locator | null = null;
  const validRoles = [
    "button", "link", "checkbox", "radio", "textbox", "combobox", "tab", "menuitem",
    "option", "heading", "img", "list", "listitem", "navigation", "main", "banner",
    "contentinfo", "dialog", "tooltip", "alert", "status", "searchbox", "switch", "slider",
  ];
  if (opts.role && validRoles.includes(opts.role)) {
    loc = page.getByRole(opts.role as Parameters<Page["getByRole"]>[0], {
      name: opts.roleName,
      exact: opts.roleExact,
    });
  } else if (opts.testId) {
    loc = page.getByTestId(opts.testId);
  } else if (opts.label) {
    loc = page.getByLabel(opts.label);
  } else if (opts.placeholder) {
    loc = page.getByPlaceholder(opts.placeholder);
  } else if (opts.text) {
    loc = page.getByText(opts.text, { exact: opts.textExact });
  } else if (opts.selector) {
    loc = page.locator(opts.selector);
  }
  if (!loc) {
    throw new Error(
      "必须提供 selector / role / text / label / placeholder / testId 中的至少一个用于定位元素。",
    );
  }
  if (typeof opts.nth === "number" && Number.isFinite(opts.nth)) {
    loc = loc.nth(opts.nth);
  }
  return loc;
}

/** 从工具参数中读取第一个存在键的原始值 */
function readArg(args: Record<string, unknown>, ...keys: string[]): unknown {
  for (const k of keys) {
    if (Object.prototype.hasOwnProperty.call(args, k)) {
      return args[k];
    }
  }
  return undefined;
}

/** 读取布尔参数（接受 true/'true'/false/'false'，其余按缺省） */
function readBoolArg(args: Record<string, unknown>, ...keys: string[]): boolean | undefined {
  const raw = readArg(args, ...keys);
  if (raw === undefined) {
    return undefined;
  }
  if (raw === true || raw === "true") {
    return true;
  }
  if (raw === false || raw === "false") {
    return false;
  }
  return undefined;
}

/** 读取字符串参数（非字符串按缺省） */
function readStringArg(args: Record<string, unknown>, ...keys: string[]): string | undefined {
  const raw = readArg(args, ...keys);
  return typeof raw === "string" ? raw : undefined;
}

/** 读取数值参数（接受 number 与数字字符串，非法按缺省） */
function readNumberArg(args: Record<string, unknown>, ...keys: string[]): number | undefined {
  const raw = readArg(args, ...keys);
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return raw;
  }
  if (typeof raw === "string") {
    const n = Number(raw);
    if (Number.isFinite(n)) {
      return n;
    }
  }
  return undefined;
}

/** 读取坐标点参数（两个坐标都必须为有限数，否则按缺省） */
function readPointArg(
  args: Record<string, unknown>,
  xKeys: string[],
  yKeys: string[],
): { x: number; y: number } | null {
  const x = readNumberArg(args, ...xKeys);
  const y = readNumberArg(args, ...yKeys);
  return x === undefined || y === undefined ? null : { x, y };
}

/** 从工具参数汇总构造定位选项（snake_case 与 camelCase 均兼容） */
function buildLocatorOpts(args: Record<string, unknown>): ResolveLocatorOpts {
  return {
    role: readStringArg(args, "role"),
    roleName: readStringArg(args, "role_name", "roleName", "name"),
    roleExact: readBoolArg(args, "role_exact", "roleExact"),
    text: readStringArg(args, "text"),
    textExact: readBoolArg(args, "text_exact", "textExact"),
    label: readStringArg(args, "label"),
    placeholder: readStringArg(args, "placeholder"),
    testId: readStringArg(args, "test_id", "testId"),
    selector: readStringArg(args, "selector"),
    nth: readNumberArg(args, "nth"),
  };
}

/**
 * 截取带前缀的定位参数（from_xxx / fromXxx）并还原为通用定位参数键名
 * @param prefix 前缀（from / to）
 */
function pickPrefixedArgs(args: Record<string, unknown>, prefix: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const pattern = new RegExp(`^${prefix}(?:_([a-z].*)|([A-Z].*))$`);
  for (const [k, v] of Object.entries(args)) {
    const m = pattern.exec(k);
    if (!m) {
      continue;
    }
    const body = m[1] ?? m[2];
    out[body[0].toLowerCase() + body.slice(1)] = v;
  }
  return out;
}

/** 计算目标元素的视口中心坐标（拖拽落点不做抖动，保证可预测） */
async function locatorCenter(locator: Locator): Promise<{ x: number; y: number }> {
  await locator.waitFor({ state: "visible", timeout: 15_000 });
  await locator.scrollIntoViewIfNeeded({ timeout: 10_000 }).catch(() => {});
  const box = await locator.boundingBox({ timeout: 10_000 });
  if (!box) {
    throw new Error("拖拽目标不可见，无法获取定位框（boundingBox）。");
  }
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** 构造成功结果载荷 */
function jsonResult(call: PlaywrightToolCall, payload: unknown): PlaywrightToolResult {
  return {
    toolCallId: call.id,
    name: call.name,
    content: JSON.stringify(payload, null, 2),
    isError: false,
  };
}

/** 构造失败结果载荷 */
function errorResult(call: PlaywrightToolCall, message: string): PlaywrightToolResult {
  return {
    toolCallId: call.id,
    name: call.name,
    content: `Error: ${message}`,
    isError: true,
  };
}

/** 生成定位目标的可读描述（用于结果与光标 label） */
function describeLocatorTarget(opts: ResolveLocatorOpts): string {
  if (opts.role) {
    return `${opts.role}${opts.roleName ? ` "${opts.roleName}"` : ""}`;
  }
  if (opts.testId) {
    return `[data-testid="${opts.testId}"]`;
  }
  if (opts.label) {
    return `label "${opts.label}"`;
  }
  if (opts.placeholder) {
    return `placeholder "${opts.placeholder}"`;
  }
  if (opts.text) {
    return `text "${opts.text}"`;
  }
  if (opts.selector) {
    return opts.selector;
  }
  return "<element>";
}

/** 判断参数中是否提供了至少一个元素定位条件 */
function hasLocatorInput(opts: ResolveLocatorOpts): boolean {
  return Boolean(
    opts.role || opts.text || opts.label || opts.placeholder || opts.testId || opts.selector,
  );
}

/** 安全解析工具结果的 JSON 载荷（解析失败返回 null） */
function parseResultPayload(content: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(content) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * 读取一次 act 期望快照：只读取当前状态，不做等待；读取异常交给轮询层重试。
 * @param params 页面、期望规格、定位选项与单次读取上限
 */
async function readBrowserExpectSnapshot(params: {
  page: Page;
  spec: BrowserExpectSpec;
  opts: ResolveLocatorOpts;
  attemptTimeoutMs: number;
}): Promise<BrowserExpectSnapshot> {
  const { page, spec, opts, attemptTimeoutMs } = params;
  const base: BrowserExpectSnapshot = {
    url: page.url(),
    visible: null,
    text: null,
    value: null,
    count: null,
  };
  if (spec.type === "url_matches") {
    return base;
  }
  const loc = pickLocator(page, opts);
  const count = await loc.count();
  if (spec.type === "has_count") {
    return { ...base, count };
  }
  if (count === 0) {
    return { ...base, count };
  }
  const first = loc.first();
  if (spec.type === "visible") {
    return { ...base, count, visible: await first.isVisible() };
  }
  if (spec.type === "has_text") {
    return {
      ...base,
      count,
      text: (await first.textContent({ timeout: attemptTimeoutMs })) ?? "",
    };
  }
  if (spec.type === "has_value") {
    return { ...base, count, value: await first.inputValue({ timeout: attemptTimeoutMs }) };
  }
  return { ...base, count };
}

/** 拖拽落点分步数（交由 Playwright 内置插值，不自研缓动） */
const DRAG_MOVE_STEPS = 12;

/** 弹窗挂起提示文案（非 dialog 动作提前返回时复用） */
const DIALOG_PENDING_NOTE =
  "该动作触发了原生弹窗，弹窗已暂存到页面队列；请尽快调用 dialog(accept=...) 处理后再继续。";

/** CDP 会话最小结构（便于测试注入普通对象） */
interface BrowserCdpSessionLike {
  /** 发送 CDP 命令 */
  send(method: string, params?: object): Promise<unknown>;
}

/** 读取主帧 CDP frameId（拿不到时返回 undefined，由 CDP 默认取根帧） */
async function readMainFrameId(
  session: BrowserCdpSessionLike,
): Promise<string | undefined> {
  try {
    const tree = (await withBrowserReadTimeout(
      session.send("Page.getFrameTree"),
      remainingBrowserReadMs(),
      "browser observe frame tree",
    )) as { frameTree?: { frame?: { id?: string } } };
    const id = tree.frameTree?.frame?.id;
    return typeof id === "string" && id ? id : undefined;
  } catch (error) {
    // info 帧信息拿不到时不阻塞 AX 读取；读取预算超时仍需上抛给快速读判定
    if (error instanceof BrowserReadTimeoutError) {
      throw error;
    }
    return undefined;
  }
}

/** 请求主帧 AX 树：优先 frameId + depth，协议不接受时逐级降级 */
async function sendAccessibilityTree(
  session: BrowserCdpSessionLike,
  budget: BrowserAxSnapshotBudget,
  frameId: string | undefined,
): Promise<unknown> {
  const boundedParams: Record<string, unknown> = { depth: budget.maxDepth };
  if (frameId) {
    boundedParams.frameId = frameId;
  }
  try {
    return await session.send("Accessibility.getFullAXTree", boundedParams);
  } catch (error) {
    if (error instanceof BrowserReadTimeoutError) {
      throw error;
    }
    // info 旧版 CDP 可能不接受 frameId：保留深度预算重试
    try {
      return await session.send("Accessibility.getFullAXTree", {
        depth: budget.maxDepth,
      });
    } catch (retryError) {
      if (retryError instanceof BrowserReadTimeoutError) {
        throw retryError;
      }
      // info 最后回退到无参请求，序列化端仍有深度/节点/字符预算兜底
      return await session.send("Accessibility.getFullAXTree");
    }
  }
}

/**
 * 读取页面主帧 AX 节点（snapshot 序列化与 audit 审计共用）
 * @param page Playwright 页面
 * @param budget 字符/深度/节点预算
 * @param signal 读取执行域中止信号
 */
async function readPageAxNodes(
  page: Page,
  budget: BrowserAxBudgetInput,
  signal: AbortSignal,
): Promise<{ nodes: BrowserAxNode[]; title: string; url: string }> {
  const resolvedBudget = resolveBrowserAxBudget(budget);
  let nodes: BrowserAxNode[] = [];
  try {
    if (signal.aborted) {
      throw new BrowserReadTimeoutError("browser observe aborted before accessibility read");
    }
    // info 会话创建与树读取都受共享剩余预算约束，避免每个子步骤重新起算完整超时
    const session = await withBrowserReadTimeout(
      page.context().newCDPSession(page),
      remainingBrowserReadMs(),
      "browser observe session",
    );
    // info 先锁定主帧再按深度抓取，避免整页 AX 树一次性遍历
    const frameId = await readMainFrameId(session);
    const resp = (await withBrowserReadTimeout(
      sendAccessibilityTree(session, resolvedBudget, frameId),
      remainingBrowserReadMs(),
      "browser observe accessibility tree",
    )) as { nodes?: BrowserAxNode[] };
    nodes = resp.nodes ?? [];
    await session.detach().catch(() => {});
  } catch (error) {
    // info 预算超时/中止必须上抛，交给快速读判定；仅普通 CDP 不可用时退化为空树
    if (error instanceof BrowserReadTimeoutError || signal.aborted) {
      throw error;
    }
    nodes = [];
  }
  const title = await withBrowserReadTimeout(
    page.title().catch(() => ""),
    remainingBrowserReadMs(),
    "browser observe title",
  );
  return { nodes, title, url: page.url() };
}

/**
 * 通过 CDP 拉取主帧可访问性树，并按主帧/深度/节点预算渲染为缩进文本
 * @param page Playwright 页面
 * @param budget 字符/深度/节点预算
 * @param signal 读取执行域中止信号
 */
async function snapshotPage(
  page: Page,
  budget: BrowserAxBudgetInput,
  signal: AbortSignal,
): Promise<{
  title: string;
  url: string;
  tree: string;
  truncated: boolean;
  nodeCount: number;
}> {
  const resolvedBudget = resolveBrowserAxBudget(budget);
  const read = await readPageAxNodes(page, budget, signal);
  const serialized = serializeBrowserAxTree(read.nodes, resolvedBudget);
  return {
    title: read.title,
    url: read.url,
    tree: serialized.tree,
    truncated: serialized.truncated,
    nodeCount: serialized.nodeCount,
  };
}

/** 让落盘扩展名与实际截图编码格式一致 */
function alignScreenshotExtension(
  filePath: string,
  format: BrowserScreenshotFormat,
): string {
  const wanted = format === "jpeg" ? ".jpg" : ".png";
  const ext = path.extname(filePath);
  const lowered = ext.toLowerCase();
  if (!ext) {
    return `${filePath}${wanted}`;
  }
  if (lowered === wanted || (format === "jpeg" && lowered === ".jpeg")) {
    return filePath;
  }
  if (lowered === ".png" || lowered === ".jpg" || lowered === ".jpeg") {
    return `${filePath.slice(0, filePath.length - ext.length)}${wanted}`;
  }
  return `${filePath}${wanted}`;
}

/**
 * 计算截图落盘路径：有工作区时落 <workspace>/.yuna/pw-captures，否则落系统临时目录
 * @param workspaceRoot 工作区根（无工作区时为 null）
 * @param format 实际截图格式（决定扩展名）
 * @returns full=绝对路径；rel=工作区相对路径（无工作区时为 null）
 */
function buildScreenshotPath(
  workspaceRoot: string | null,
  format: BrowserScreenshotFormat,
): { full: string; rel: string | null } {
  const ext = format === "jpeg" ? "jpg" : "png";
  const fileName = `pw-${new Date().toISOString().replace(/[:.]/g, "-").replace(/Z$/, "Z")}.${ext}`;
  if (workspaceRoot) {
    const rel = path.posix.join(".yuna", "pw-captures", fileName);
    const full = path.resolve(workspaceRoot, rel);
    return { full, rel };
  }
  return { full: path.join(os.tmpdir(), "yuna-pw-captures", fileName), rel: null };
}

/**
 * 执行 Playwright 工具调用（action 分发入口）
 * @param call 工具调用载荷（arguments.action 决定分支）
 * @param ctx 宿主与工作区上下文
 */
export async function executePlaywrightTool(
  call: PlaywrightToolCall,
  ctx: PlaywrightToolContext,
): Promise<PlaywrightToolResult> {
  const action = String(call.arguments.action ?? "").trim();
  if (!action) {
    return errorResult(call, "action is required");
  }

  if (action === "status") {
    const s = await getPlaywrightStatus();
    return jsonResult(call, s);
  }

  // info 一次工具调用即一个读取运行域，observe/screenshot 等共享同一剩余预算
  const budgetMs = readNumberArg(call.arguments, "timeout_ms", "timeoutMs");
  return await runWithBrowserReadBudget(budgetMs, async () => {
  // info 自动化能力未启用时先诚实报错，避免无谓地打开浏览器窗口
  const automation = await getPlaywrightStatus();
  if (!automation.enabled) {
    return errorResult(
      call,
      "AI 浏览器自动化已被禁用（环境变量 YUNA_AI_BROWSER=0）。请取消该设置后重启。",
    );
  }

  let page: Page;
  let webContentsId = 0;
  // info 验收/嵌套进程可注入已连接的真实 Playwright 页面，跳过 Electron 窗口探测
  if (ctx.pageProvider) {
    try {
      const provided = await ctx.pageProvider();
      page = provided.page;
      webContentsId = provided.webContentsId;
    } catch (e) {
      return errorResult(call, e instanceof Error ? e.message : String(e));
    }
  } else {
    // info 按需自启：窗口未开时自动打开并等待渲染层就绪，取代「要求用户先手动开窗」
    // info 导航动作把目标 URL 作为初始标签页，避免开出来停在空白页导致无法接管
    const navUrl = action === "navigate" ? readStringArg(call.arguments, "url") : undefined;
    const ensured = await ensureYunaBrowserWindowReady(ctx.hostKey, { initialUrl: navUrl });
    if (!ensured.ok) {
      return errorResult(
        call,
        `未能自动打开内置浏览器窗口（${ensured.error ?? "unknown"}）。请稍后重试。`,
      );
    }
    // info 新建窗口且未给导航目标：必然停在空白页，直接给导航指引而非空等页面就绪
    if (ensured.opened && !navUrl) {
      return errorResult(
        call,
        "内置浏览器窗口已自动打开，但当前仍是空白页。请先执行 navigate 到目标 URL，再执行该动作。",
      );
    }

    let resolved: Awaited<ReturnType<typeof acquirePageForHost>>;
    try {
      resolved = await acquirePageForHost(
        {
          hostKey: ctx.hostKey,
          tabId: readStringArg(call.arguments, "tab_id", "tabId"),
        },
        { waitForPageMs: 20_000 },
      );
    } catch (e) {
      return errorResult(call, e instanceof Error ? e.message : String(e));
    }
    page = resolved.page;
    webContentsId = resolved.webContentsId;
  }
  // info 页面生命周期内只注册一次 dialog 监听：后续 click 等动作触发的弹窗会进入队列，
  // info 等待模型调用 dialog 动作处理，避免原生弹窗被 Playwright 默认自动关闭
  ensurePageDialogHub(page);

  // info 队列中已有未处理弹窗时，除 dialog 外的动作直接让出：
  // info 页面此时被原生弹窗阻塞，继续执行只会白等到超时
  if (action !== "dialog") {
    const queued = peekQueuedDialog(page);
    if (queued) {
      return jsonResult(call, { ok: true, dialogPending: queued, note: DIALOG_PENDING_NOTE });
    }
  }

  // info 已隔离的无响应页面不再等待，直接返回恢复指引；导航动作负责恢复
  if (action !== "navigate" && action !== "reload") {
    const quarantined = getBrowserTargetQuarantineReason(page);
    if (quarantined) {
      return errorResult(call, quarantined);
    }
  }

  try {
    switch (action) {
      case "navigate": {
        // info 导航会替换页面渲染进程，先解除隔离，让 reload/goto 成为恢复路径
        clearBrowserTargetQuarantine(page);
        const url = readStringArg(call.arguments, "url");
        if (!url) {
          return errorResult(call, "url is required for navigate");
        }
        const waitUntilRaw = readStringArg(call.arguments, "wait_until", "waitUntil") ?? "load";
        const waitUntil = (["load", "domcontentloaded", "networkidle", "commit"] as const).includes(
          waitUntilRaw as "load",
        )
          ? (waitUntilRaw as "load" | "domcontentloaded" | "networkidle" | "commit")
          : "load";
        const timeoutMs = readNumberArg(call.arguments, "timeout_ms", "timeoutMs") ?? 30_000;
        // info 归一为可直接加载的 URL（纯文本/域名退化为搜索或补 https），与内置浏览器地址栏语义一致
        // info 导航可能触发 beforeunload 弹窗，赛跑后提前让出，弹窗留给 dialog 动作处理
        const resp = await raceActionWithDialog(
          page,
          page.goto(normalizeBrowserSeedUrl(url), { waitUntil, timeout: timeoutMs }),
        );
        if (isDialogPendingInfo(resp)) {
          return jsonResult(call, { ok: true, dialogPending: resp, note: DIALOG_PENDING_NOTE });
        }
        return jsonResult(call, {
          ok: true,
          url: page.url(),
          status: resp?.status() ?? null,
          title: await page.title().catch(() => ""),
        });
      }
      case "reload": {
        const waitUntilRaw = readStringArg(call.arguments, "wait_until", "waitUntil") ?? "load";
        const waitUntil = (["load", "domcontentloaded", "networkidle", "commit"] as const).includes(
          waitUntilRaw as "load",
        )
          ? (waitUntilRaw as "load" | "domcontentloaded" | "networkidle" | "commit")
          : "load";
        const timeoutMs = readNumberArg(call.arguments, "timeout_ms", "timeoutMs") ?? 30_000;
        // info reload 同样结束旧渲染进程，解除无响应隔离
        clearBrowserTargetQuarantine(page);
        const resp = await raceActionWithDialog(
          page,
          page.reload({ waitUntil, timeout: timeoutMs }),
        );
        if (isDialogPendingInfo(resp)) {
          return jsonResult(call, { ok: true, dialogPending: resp, note: DIALOG_PENDING_NOTE });
        }
        return jsonResult(call, {
          ok: true,
          url: page.url(),
          status: resp?.status() ?? null,
          title: await page.title().catch(() => ""),
        });
      }
      case "frame_list": {
        const mainFrame = resolveBrowserMainFrame(webContentsId);
        if (!mainFrame) {
          return errorResult(
            call,
            "frame-list-unavailable: the page webContents is no longer available",
          );
        }
        const frames = listBrowserFrames(mainFrame);
        return jsonResult(call, {
          ok: true,
          mainFrameId: String(mainFrame.frameTreeNodeId),
          total: frames.length,
          frames,
        });
      }
      case "click": {
        // info frame 级点击：指定 frame_id 时在目标帧内执行，不做主帧静默回退
        const frameId = readStringArg(call.arguments, "frame_id", "frameId");
        if (frameId) {
          const selector = readStringArg(call.arguments, "selector");
          if (!selector) {
            return errorResult(
              call,
              "selector is required when frame_id is set (frame ops do not support role/text locators)",
            );
          }
          const mainFrame = resolveBrowserMainFrame(webContentsId);
          if (!mainFrame) {
            return errorResult(
              call,
              "frame-click-failed: the page webContents is no longer available",
            );
          }
          const raw = await executeInBrowserFrame(
            mainFrame,
            frameId,
            buildBrowserClickScript({ selector }),
          );
          return jsonResult(call, { ok: true, frameId, result: raw });
        }
        const opts = buildLocatorOpts(call.arguments);
        const loc = pickLocator(page, opts);
        const target = describeLocatorTarget(opts);
        const labelText = readStringArg(call.arguments, "label_text", "cursorLabel") ?? `点击 ${target}`;
        const outcome = await raceActionWithDialog(page, humanClick(page, loc, { label: labelText }));
        if (isDialogPendingInfo(outcome)) {
          return jsonResult(call, {
            ok: true,
            target,
            dialogPending: outcome,
            note: DIALOG_PENDING_NOTE,
          });
        }
        return jsonResult(call, { ok: true, target, point: outcome });
      }
      case "click_at": {
        const point = readPointArg(call.arguments, ["x"], ["y"]);
        if (!point) {
          return errorResult(call, "x and y are required for click_at");
        }
        const css = readBoolArg(call.arguments, "css") === true;
        const count = readNumberArg(call.arguments, "count");
        const labelText =
          readStringArg(call.arguments, "label_text", "cursorLabel") ??
          `点击坐标 (${point.x}, ${point.y})`;
        // info 坐标按最近一张视口截图帧还原；弹窗赛跑语义与 click 一致
        const outcome = await raceActionWithDialog(
          page,
          humanClickAt(page, point.x, point.y, {
            css,
            label: labelText,
            count: count !== undefined && count > 1 ? Math.floor(count) : undefined,
          }),
        );
        if (isDialogPendingInfo(outcome)) {
          return jsonResult(call, {
            ok: true,
            point,
            dialogPending: outcome,
            note: DIALOG_PENDING_NOTE,
          });
        }
        return jsonResult(call, { ok: true, point, viewportPoint: outcome });
      }
      case "mouse_move": {
        const point = readPointArg(call.arguments, ["x"], ["y"]);
        if (!point) {
          return errorResult(call, "x and y are required for mouse_move");
        }
        const css = readBoolArg(call.arguments, "css") === true;
        const steps = readNumberArg(call.arguments, "steps");
        const labelText =
          readStringArg(call.arguments, "label_text", "cursorLabel") ??
          `移动坐标 (${point.x}, ${point.y})`;
        const viewportPoint = await humanMouseMove(page, point.x, point.y, {
          css,
          label: labelText,
          ...(steps !== undefined ? { steps: Math.max(1, Math.floor(steps)) } : {}),
        });
        return jsonResult(call, { ok: true, point, viewportPoint });
      }
      case "hover": {
        const opts = buildLocatorOpts(call.arguments);
        const loc = pickLocator(page, opts);
        const target = describeLocatorTarget(opts);
        const labelText = readStringArg(call.arguments, "label_text", "cursorLabel") ?? `悬停 ${target}`;
        const outcome = await raceActionWithDialog(page, humanHover(page, loc, { label: labelText }));
        if (isDialogPendingInfo(outcome)) {
          return jsonResult(call, { ok: true, target, dialogPending: outcome, note: DIALOG_PENDING_NOTE });
        }
        return jsonResult(call, { ok: true, target, point: outcome });
      }
      case "fill": {
        // info frame 级填值：指定 frame_id 时在目标帧内执行，不做主帧静默回退
        const frameId = readStringArg(call.arguments, "frame_id", "frameId");
        if (frameId) {
          const selector = readStringArg(call.arguments, "selector");
          if (!selector) {
            return errorResult(
              call,
              "selector is required when frame_id is set (frame ops do not support role/text locators)",
            );
          }
          const mainFrame = resolveBrowserMainFrame(webContentsId);
          if (!mainFrame) {
            return errorResult(
              call,
              "frame-input-failed: the page webContents is no longer available",
            );
          }
          const raw = await executeInBrowserFrame(
            mainFrame,
            frameId,
            buildBrowserInputScript({
              selector,
              text: readStringArg(call.arguments, "text", "value") ?? "",
              pressEnter: readBoolArg(call.arguments, "press_enter", "pressEnter") === true,
            }),
          );
          return jsonResult(call, { ok: true, frameId, result: raw });
        }
        const opts = buildLocatorOpts(call.arguments);
        const loc = pickLocator(page, opts);
        const text = readStringArg(call.arguments, "text", "value") ?? "";
        const target = describeLocatorTarget(opts);
        const labelText = readStringArg(call.arguments, "label_text", "cursorLabel") ?? `填写 ${target}`;
        const outcome = await raceActionWithDialog(
          page,
          humanType(page, loc, text, {
            label: labelText,
            clearFirst: readBoolArg(call.arguments, "clear_first", "clearFirst") ?? true,
            minPerCharMs: readNumberArg(call.arguments, "min_per_char_ms") ?? 60,
            maxPerCharMs: readNumberArg(call.arguments, "max_per_char_ms") ?? 160,
          }),
        );
        if (isDialogPendingInfo(outcome)) {
          return jsonResult(call, { ok: true, target, dialogPending: outcome, note: DIALOG_PENDING_NOTE });
        }
        return jsonResult(call, { ok: true, target, length: text.length });
      }
      case "press_key": {
        const key = readStringArg(call.arguments, "key");
        if (!key) {
          return errorResult(call, "key is required for press_key");
        }
        const labelText = readStringArg(call.arguments, "label_text", "cursorLabel") ?? `按键 ${key}`;
        const outcome = await raceActionWithDialog(
          page,
          humanPressKey(page, key, { label: labelText }),
        );
        if (isDialogPendingInfo(outcome)) {
          return jsonResult(call, { ok: true, key, dialogPending: outcome, note: DIALOG_PENDING_NOTE });
        }
        return jsonResult(call, { ok: true, key });
      }
      case "scroll": {
        const deltaY = readNumberArg(call.arguments, "delta_y", "deltaY") ?? 0;
        if (!deltaY) {
          return errorResult(call, "delta_y is required for scroll");
        }
        const outcome = await raceActionWithDialog(
          page,
          humanScroll(page, deltaY, {
            stepPx: readNumberArg(call.arguments, "step_px") ?? 120,
            stepDelayMs: readNumberArg(call.arguments, "step_delay_ms") ?? 30,
          }),
        );
        if (isDialogPendingInfo(outcome)) {
          return jsonResult(call, { ok: true, deltaY, dialogPending: outcome, note: DIALOG_PENDING_NOTE });
        }
        return jsonResult(call, { ok: true, deltaY });
      }
      case "wait_for": {
        const opts = buildLocatorOpts(call.arguments);
        const stateRaw = readStringArg(call.arguments, "state") ?? "visible";
        const waitState = (["attached", "detached", "visible", "hidden"] as const).includes(
          stateRaw as "visible",
        )
          ? (stateRaw as "attached" | "detached" | "visible" | "hidden")
          : "visible";
        const timeoutMs = readNumberArg(call.arguments, "timeout_ms", "timeoutMs") ?? 15_000;
        if (!opts.role && !opts.text && !opts.label && !opts.placeholder && !opts.testId && !opts.selector) {
          // info 未给定位条件时退化为等待页面加载就绪；弹窗挂起时立即让出
          const outcome = await raceActionWithDialog(
            page,
            page.waitForLoadState("load", { timeout: timeoutMs }),
          );
          if (isDialogPendingInfo(outcome)) {
            return jsonResult(call, { ok: true, mode: "load", dialogPending: outcome, note: DIALOG_PENDING_NOTE });
          }
          return jsonResult(call, { ok: true, mode: "load" });
        }
        const loc = pickLocator(page, opts);
        const outcome = await raceActionWithDialog(
          page,
          loc.waitFor({ state: waitState, timeout: timeoutMs }),
        );
        if (isDialogPendingInfo(outcome)) {
          return jsonResult(call, {
            ok: true,
            target: describeLocatorTarget(opts),
            state: waitState,
            dialogPending: outcome,
            note: DIALOG_PENDING_NOTE,
          });
        }
        return jsonResult(call, { ok: true, target: describeLocatorTarget(opts), state: waitState });
      }
      case "evaluate": {
        // info Function 包装：天然支持多语句与顶层 await，
        // 无需要求模型自包 IIFE
        const expression = readStringArg(call.arguments, "expression", "js");
        if (!expression) {
          return errorResult(call, "expression is required for evaluate");
        }
        const fn = new Function(
          '"use strict"; return (async () => {\n' + expression + "\n})();",
        );
        const result = await raceActionWithDialog(page, page.evaluate(fn as () => unknown));
        if (isDialogPendingInfo(result)) {
          return jsonResult(call, {
            ok: true,
            dialogPending: result,
            note: DIALOG_PENDING_NOTE,
          });
        }
        let serialized: string;
        try {
          serialized = JSON.stringify(result);
          if (serialized && serialized.length > 4000) {
            serialized = serialized.slice(0, 4000) + "...[truncated]";
          }
        } catch {
          serialized = String(result);
        }
        return jsonResult(call, { ok: true, result: serialized });
      }
      case "snapshot": {
        const budget: BrowserAxBudgetInput = {
          maxChars:
            readNumberArg(call.arguments, "max_chars", "maxChars") ??
            BROWSER_AX_DEFAULT_MAX_CHARS,
          maxDepth: readNumberArg(call.arguments, "max_depth", "maxDepth"),
          maxNodes: readNumberArg(call.arguments, "max_nodes", "maxNodes"),
        };
        // info 观察读与截图共用同一运行预算，页面卡死时快速返回 unresponsive
        const snap = await runBrowserQuickRead({
          label: "observe (snapshot)",
          target: page,
          read: (signal) => raceActionWithDialog(page, snapshotPage(page, budget, signal)),
          probe: () => page.evaluate(() => true),
        });
        if (isDialogPendingInfo(snap)) {
          return jsonResult(call, { ok: true, dialogPending: snap, note: DIALOG_PENDING_NOTE });
        }
        return jsonResult(call, snap);
      }
      case "audit": {
        // info 审计同样以主帧 AX 快照为唯一数据源，不注入任何造假的页面数据
        const budget = resolveBrowserAxBudget({
          maxDepth: readNumberArg(call.arguments, "max_depth", "maxDepth"),
          maxNodes: readNumberArg(call.arguments, "max_nodes", "maxNodes"),
        });
        const maxIssues = readNumberArg(call.arguments, "max_issues", "maxIssues");
        const maxTopIssues = readNumberArg(
          call.arguments,
          "max_top_issues",
          "maxTopIssues",
        );
        // info 审计读与截图共用同一运行预算，页面卡死时快速返回 unresponsive
        const audited = await runBrowserQuickRead({
          label: "observe (audit)",
          target: page,
          read: (signal) =>
            raceActionWithDialog(
              page,
              (async () => {
                const read = await readPageAxNodes(page, budget, signal);
                return {
                  title: read.title,
                  url: read.url,
                  normalized: normalizeA11yResult({
                    nodes: read.nodes,
                    maxNodes: budget.maxNodes,
                    maxIssues,
                  }),
                };
              })(),
            ),
          probe: () => page.evaluate(() => true),
        });
        if (isDialogPendingInfo(audited)) {
          return jsonResult(call, {
            ok: true,
            dialogPending: audited,
            note: DIALOG_PENDING_NOTE,
          });
        }
        return jsonResult(call, {
          ok: true,
          title: audited.title,
          url: audited.url,
          nodeCount: audited.normalized.nodeCount,
          issueCount: audited.normalized.issueCount,
          severityCounts: audited.normalized.severityCounts,
          truncated: audited.normalized.truncated,
          truncatedReasons: audited.normalized.truncatedReasons,
          summary: formatA11ySummary(audited.normalized, { maxTopIssues }),
          issues: audited.normalized.issues,
        });
      }
      case "screenshot": {
        const fullPage = readBoolArg(call.arguments, "full_page", "fullPage") ?? false;
        const userPath = readStringArg(call.arguments, "file_path", "filePath");
        const rawBuffer = await runBrowserQuickRead({
          label: "screenshot",
          target: page,
          read: async (signal) => {
            if (signal.aborted) {
              throw new BrowserReadTimeoutError("browser screenshot aborted");
            }
            try {
              // info 截图自身超时取共享剩余预算，并与对话框 pending 竞争；页面挂起时快速让出
              return await raceActionWithDialog(
                page,
                page.screenshot({
                  fullPage,
                  type: "png",
                  // info CSS 像素尺寸：图像位置即页面视口位置，高分辨率缩放不改变坐标
                  scale: "css",
                  timeout: remainingBrowserReadMs(),
                }),
              );
            } catch (error) {
              // info 远程应用页面（iframe + canvas 渲染）对 CDP Page.captureScreenshot
              // info 存在「Chrome sent no answer」类无响应行为：超时/协议错误时降级为
              // info 页面内 <canvas>.toDataURL('image/png') 帧兜底（fullPage 语义不支持，按视口帧）
              const degrade =
                !fullPage &&
                !isDialogPendingInfo(error) &&
                (error instanceof BrowserReadTimeoutError ||
                  (error instanceof Error &&
                    /no answer|timeout|timed out|session closed|target closed/i.test(error.message)));
              if (!degrade) {
                throw error;
              }
              const dataUrl = await page.evaluate(
                `(() => {
                  const canvas = document.querySelector('canvas');
                  if (!canvas) return '';
                  try { return canvas.toDataURL('image/png'); } catch { return ''; }
                })()`,
              );
              if (typeof dataUrl === 'string' && dataUrl.startsWith('data:image/png;base64,')) {
                return Buffer.from(dataUrl.slice('data:image/png;base64,'.length), 'base64');
              }
              throw error;
            }
          },
          probe: () => page.evaluate(() => true),
        });
        if (isDialogPendingInfo(rawBuffer)) {
          return jsonResult(call, {
            ok: true,
            dialogPending: rawBuffer,
            note: DIALOG_PENDING_NOTE,
          });
        }
        // info 长边/字节超限时统一缩放并按需回落缩略图，同时记录视口映射帧
        const area = fullPage ? "page" : "viewport";
        const prepared = await prepareBrowserScreenshot({
          bytes: Buffer.from(rawBuffer),
          area,
          maxBytes: readNumberArg(call.arguments, "max_bytes", "maxBytes"),
        });
        const out = userPath
          ? {
              full: alignScreenshotExtension(
                path.resolve(ctx.workspaceRoot ?? process.cwd(), userPath),
                prepared.format,
              ),
              rel: null as string | null,
            }
          : buildScreenshotPath(ctx.workspaceRoot, prepared.format);
        fs.mkdirSync(path.dirname(out.full), { recursive: true });
        fs.writeFileSync(out.full, prepared.buffer);
        if (area === "viewport") {
          getBrowserPointerSpace(page).use(prepared.frame);
        }
        return jsonResult(call, {
          ok: true,
          path: out.full,
          relPath: out.rel,
          format: prepared.format,
          thumbnail: prepared.thumbnail,
          byteCapApplied: prepared.byteCapApplied,
          sizeBytes: prepared.buffer.length,
          width: prepared.width,
          height: prepared.height,
          ...(prepared.frame ? { viewport: prepared.frame.viewport } : {}),
          ...(prepared.note ? { scaleNote: prepared.note } : {}),
          url: page.url(),
        });
      }
      case "assert": {
        const opts = buildLocatorOpts(call.arguments);
        const expectation = readStringArg(call.arguments, "expect") ?? "visible";
        const expectedText = readStringArg(call.arguments, "expected_text", "expectedText");
        const expectedCount = readNumberArg(call.arguments, "expected_count", "expectedCount");
        const target = describeLocatorTarget(opts);
        const loc = pickLocator(page, opts);
        const timeout = readNumberArg(call.arguments, "timeout_ms", "timeoutMs") ?? 8_000;
        switch (expectation) {
          case "visible":
            await loc.waitFor({ state: "visible", timeout });
            break;
          case "hidden":
            await loc.waitFor({ state: "hidden", timeout });
            break;
          case "has_text": {
            if (!expectedText) {
              return errorResult(call, "expected_text required for has_text");
            }
            const actual = (await loc.first().textContent({ timeout })) ?? "";
            if (!actual.includes(expectedText)) {
              return errorResult(call, `assert has_text failed on ${target}: actual="${actual.trim().slice(0, 200)}"`);
            }
            break;
          }
          case "has_value": {
            if (expectedText == null) {
              return errorResult(call, "expected_text required for has_value");
            }
            const actual = await loc.first().inputValue({ timeout });
            if (actual !== expectedText) {
              return errorResult(call, `assert has_value failed on ${target}: actual="${actual}"`);
            }
            break;
          }
          case "has_count": {
            if (expectedCount == null) {
              return errorResult(call, "expected_count required for has_count");
            }
            const actual = await loc.count();
            if (actual !== expectedCount) {
              return errorResult(call, `assert has_count failed on ${target}: actual=${actual}`);
            }
            break;
          }
          case "url_matches": {
            if (!expectedText) {
              return errorResult(call, "expected_text (regex) required for url_matches");
            }
            if (!new RegExp(expectedText).test(page.url())) {
              return errorResult(call, `assert url_matches failed: url=${page.url()}`);
            }
            break;
          }
          default:
            return errorResult(call, `unknown expect "${expectation}"`);
        }
        return jsonResult(call, { ok: true, target, expect: expectation });
      }
      case "act": {
        // info act = 先执行一个真实动作，再按 expect 校验真实 DOM/URL；动作或校验失败都不报成功
        const innerAction = readStringArg(
          call.arguments,
          "act_action",
          "actAction",
          "do_action",
          "doAction",
        );
        if (!innerAction) {
          return errorResult(
            call,
            "act_action is required for act (e.g. click/fill/press_key/navigate)",
          );
        }
        if (
          !(PLAYWRIGHT_ACT_INNER_ACTIONS as readonly string[]).includes(innerAction)
        ) {
          return errorResult(call, `act does not support action "${innerAction}"`);
        }
        const opts = buildLocatorOpts(call.arguments);
        let spec: BrowserExpectSpec;
        try {
          spec = parseBrowserExpectSpec(call.arguments);
        } catch (e) {
          return errorResult(call, e instanceof Error ? e.message : String(e));
        }
        // info 需要定位的期望若缺少定位条件，立即明确报错，避免空等到超时
        if (spec.type !== "url_matches" && !hasLocatorInput(opts)) {
          return errorResult(
            call,
            `act expect ${spec.type} requires a locator (selector/role/text/label/placeholder/test_id)`,
          );
        }
        // info 复用同一执行器执行内层动作：注入当前 page，走真实 click/fill/press/navigate 逻辑
        const innerResult = await executePlaywrightTool(
          {
            id: call.id,
            name: call.name,
            arguments: { ...call.arguments, action: innerAction },
          },
          {
            hostKey: ctx.hostKey,
            workspaceRoot: ctx.workspaceRoot,
            pageProvider: async () => ({
              page,
              context: page.context(),
              webContentsId,
            }),
          },
        );
        if (innerResult.isError) {
          const detail = innerResult.content.replace(/^Error:\s*/, "");
          return errorResult(call, `act ${innerAction} failed: ${detail}`);
        }
        // info 内层动作触发原生弹窗时页面被阻塞，跳过期望校验并交回 dialog 流程
        const innerPayload = parseResultPayload(innerResult.content);
        if (innerPayload && innerPayload.dialogPending) {
          return jsonResult(call, {
            ok: true,
            action: innerAction,
            expect: spec.type,
            dialogPending: innerPayload.dialogPending,
            note: "act 动作触发了原生弹窗，期望校验已跳过；请先处理 dialog 后重试。",
          });
        }
        const timeoutMs =
          readNumberArg(
            call.arguments,
            "expect_timeout_ms",
            "expectTimeoutMs",
            "timeout_ms",
            "timeoutMs",
          ) ?? 8_000;
        const pollMs = readNumberArg(call.arguments, "poll_ms", "pollMs") ?? 100;
        const outcome = await waitForBrowserExpect({
          spec,
          timeoutMs,
          pollMs,
          signal: currentBrowserReadSignal(),
          readSnapshot: (s) =>
            readBrowserExpectSnapshot({
              page,
              spec: s,
              opts,
              attemptTimeoutMs: Math.min(timeoutMs, 1_000),
            }),
        });
        if (!outcome.ok) {
          return errorResult(call, `act expect ${spec.type} failed: ${outcome.reason}`);
        }
        return jsonResult(call, {
          ok: true,
          action: innerAction,
          expect: spec.type,
          ...(spec.type === "url_matches" ? {} : { target: describeLocatorTarget(opts) }),
          url: page.url(),
        });
      }
      case "drag": {
        // info 坐标拖拽：源/终点均按最近一张视口截图帧还原，与 click_at / mouse_move 同一套映射
        const fromPoint = readPointArg(call.arguments, ["from_x", "fromX"], ["from_y", "fromY"]);
        const toPoint = readPointArg(call.arguments, ["to_x", "toX"], ["to_y", "toY"]);
        if (fromPoint || toPoint) {
          if (!fromPoint || !toPoint) {
            return errorResult(
              call,
              "from_x/from_y and to_x/to_y are required together for coordinate drag",
            );
          }
          const css = readBoolArg(call.arguments, "css") === true;
          const start: BrowserPointerPoint = { ...fromPoint, css };
          const end: BrowserPointerPoint = { ...toPoint, css };
          const outcome = await raceActionWithDialog(
            page,
            (async () => {
              const point = resolveBrowserPointerPoint(page, start);
              const dropPoint = resolveBrowserPointerPoint(page, end);
              await page.mouse.move(point.x, point.y);
              await page.mouse.down();
              try {
                await page.mouse.move(dropPoint.x, dropPoint.y, { steps: DRAG_MOVE_STEPS });
                await page.waitForTimeout(80);
                return { point, dropPoint };
              } finally {
                // info 无论中途成败都抬起按键，避免鼠标停留在按下状态
                await page.mouse.up().catch(() => {});
              }
            })(),
          );
          if (isDialogPendingInfo(outcome)) {
            return jsonResult(call, {
              ok: true,
              from: `(${fromPoint.x}, ${fromPoint.y})`,
              to: `(${toPoint.x}, ${toPoint.y})`,
              dialogPending: outcome,
              note: DIALOG_PENDING_NOTE,
            });
          }
          return jsonResult(call, {
            ok: true,
            from: `(${fromPoint.x}, ${fromPoint.y})`,
            to: `(${toPoint.x}, ${toPoint.y})`,
            ...outcome,
          });
        }
        const opts = buildLocatorOpts(pickPrefixedArgs(call.arguments, "from"));
        const dropOpts = buildLocatorOpts(pickPrefixedArgs(call.arguments, "to"));
        const loc = pickLocator(page, opts);
        const dropLoc = pickLocator(page, dropOpts);
        const from = describeLocatorTarget(opts);
        const to = describeLocatorTarget(dropOpts);
        const labelText =
          readStringArg(call.arguments, "label_text", "cursorLabel") ?? `拖拽 ${from} → ${to}`;
        // info 拖拽过程可能触发弹窗；赛跑提前让出，后台 finally 仍会抬起鼠标
        const outcome = await raceActionWithDialog(
          page,
          (async () => {
            // info 先缓动到源并按下，再取目标中心：避免目标滚动把源从指针下移走
            const point = await humanHover(page, loc, { label: labelText });
            await page.mouse.down();
            try {
              const dropPoint = await locatorCenter(dropLoc);
              await page.mouse.move(dropPoint.x, dropPoint.y, { steps: DRAG_MOVE_STEPS });
              await page.waitForTimeout(80);
              return { point, dropPoint };
            } finally {
              // info 无论中途成败都抬起按键，避免鼠标停留在按下状态
              await page.mouse.up().catch(() => {});
            }
          })(),
        );
        if (isDialogPendingInfo(outcome)) {
          return jsonResult(call, {
            ok: true,
            from,
            to,
            dialogPending: outcome,
            note: DIALOG_PENDING_NOTE,
          });
        }
        return jsonResult(call, { ok: true, from, to, ...outcome });
      }
      case "dialog": {
        const accept = readBoolArg(call.arguments, "accept", "accept_modal", "acceptModal");
        if (accept === undefined) {
          return errorResult(call, "accept is required for dialog (true=accept, false=dismiss)");
        }
        const timeoutMs = readNumberArg(call.arguments, "timeout_ms", "timeoutMs") ?? 5_000;
        const outcome = await takeQueuedDialog(page, {
          accept,
          promptText: readStringArg(call.arguments, "prompt_text", "promptText"),
          timeoutMs,
        });
        return jsonResult(call, { ok: true, ...outcome });
      }
      case "form": {
        // info 读取表单结构：selector 缺省返回页面全部表单与表单外控件
        const selector = readStringArg(call.arguments, "selector", "form_selector", "formSelector");
        const forms = await summarizeForms(page, selector);
        return jsonResult(call, { ok: true, forms });
      }
      case "form_fill": {
        // info 按字段填值：fields 支持按字段名/标签/选择器索引的对象，或 {selector,value} 数组；可选触发提交
        const selector = readStringArg(call.arguments, "selector", "form_selector", "formSelector");
        const summary = await summarizeForms(page, selector);
        const summaries = Array.isArray(summary) ? summary : summary ? [summary] : [];
        const entries = resolveFormFillEntries(summaries, call.arguments.fields);
        if (entries.length === 0) {
          return errorResult(
            call,
            "fields is required for form_fill (object keyed by field name/label/selector, or an array of {selector, value})",
          );
        }
        const fillOutcome = await raceActionWithDialog(page, fillFormFields(page, entries));
        if (isDialogPendingInfo(fillOutcome)) {
          return jsonResult(call, { ok: true, filled: [], dialogPending: fillOutcome, note: DIALOG_PENDING_NOTE });
        }
        let submit: unknown;
        if (readBoolArg(call.arguments, "submit") === true) {
          const submitted = await raceActionWithDialog(page, submitForm(page, selector));
          if (isDialogPendingInfo(submitted)) {
            return jsonResult(call, { ok: true, filled: fillOutcome, dialogPending: submitted, note: DIALOG_PENDING_NOTE });
          }
          submit = submitted;
        }
        const failed = fillOutcome.filter((entry) => !entry.ok);
        return jsonResult(call, {
          ok: failed.length === 0,
          filled: fillOutcome,
          ...(submit ? { submit } : {}),
          ...(failed.length > 0 ? { failed } : {}),
        });
      }
      case "page_dialogs": {
        // info 列出页面内 DOM 对话框（原生 alert/confirm/prompt 走 dialog 动作）
        const dialogs = await listPageDialogs(page);
        return jsonResult(call, {
          ok: true,
          total: dialogs.length,
          dialogs,
          notices: dialogs.map(pageDialogNotice),
        });
      }
      case "menu_path": {
        // info 读取菜单层级路径；selector 缺省时列出可由可见菜单项展开的隐藏菜单项
        const selector = readStringArg(call.arguments, "selector");
        const scan = await scanMenuPath(page, selector ? { selector } : {});
        return jsonResult(call, { ok: true, ...scan });
      }
      case "menu_click": {
        // info 逐级展开并点击隐藏菜单项：tag 取自 menu_path，path 为最外层优先的标签序列
        const tag = readStringArg(call.arguments, "tag", "menu_tag", "menuTag");
        const rawPath = call.arguments.path;
        const path = Array.isArray(rawPath)
          ? rawPath.filter((part): part is string => typeof part === "string")
          : undefined;
        if (!tag && (!path || path.length === 0)) {
          return errorResult(call, "menu_click requires tag (from menu_path) or path (outermost-first labels)");
        }
        const clickedOutcome = await raceActionWithDialog(
          page,
          clickMenuPath(page, {
            ...(tag ? { tag } : {}),
            ...(path ? { path } : {}),
            timeoutMs: readNumberArg(call.arguments, "timeout_ms", "timeoutMs") ?? 10_000,
          }),
        );
        if (isDialogPendingInfo(clickedOutcome)) {
          return jsonResult(call, { ok: true, dialogPending: clickedOutcome, note: DIALOG_PENDING_NOTE });
        }
        if (!clickedOutcome) {
          return errorResult(
            call,
            `menu item not found (tag=${tag ?? "-"}, path=${(path ?? []).join(" > ") || "-"})`,
          );
        }
        return jsonResult(call, { ok: true, clicked: clickedOutcome });
      }
      default:
        return errorResult(call, `unknown action "${action}"`);
    }
  } catch (e) {
    return errorResult(call, e instanceof Error ? e.message : String(e));
  }
  });
}
