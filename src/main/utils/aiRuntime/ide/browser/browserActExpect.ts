// info 浏览器 act 期望校验纯逻辑：解析期望条件、按真实快照判定、在超时/中止前轮询等待。
// info 本模块不依赖 Playwright / Electron，快照读取由调用方注入，便于单元测试。

/** 期望条件类型全集 */
export const BROWSER_EXPECT_TYPES = ["visible", "has_text", "has_value", "has_count", "url_matches"] as const;

/** 期望条件类型 */
export type BrowserExpectType = (typeof BROWSER_EXPECT_TYPES)[number];

/** 解析后的期望规格 */
export interface BrowserExpectSpec {
  /** 期望类型 */
  type: BrowserExpectType;
  /** 文本期望（has_text / has_value / url_matches 使用） */
  text?: string;
  /** 数量期望（has_count 使用） */
  count?: number;
  /** 预编译的 URL 正则（url_matches 使用） */
  regex?: RegExp;
}

/** 单次读取得到的页面快照 */
export interface BrowserExpectSnapshot {
  /** 当前页面 URL */
  url: string;
  /** 目标元素是否可见（未读取为 null） */
  visible: boolean | null;
  /** 目标元素文本（未读取为 null） */
  text: string | null;
  /** 目标元素值（未读取为 null） */
  value: string | null;
  /** 目标元素匹配数量（未读取为 null） */
  count: number | null;
  /** 本次读取失败原因（读取异常时填充） */
  error?: string;
}

/** 期望判定结果 */
export interface BrowserExpectResult {
  /** 是否满足期望 */
  ok: boolean;
  /** 判定说明（失败时为失败原因） */
  reason: string;
}

/** 轮询等待选项 */
export interface BrowserExpectWaitOptions {
  /** 期望规格 */
  spec: BrowserExpectSpec;
  /** 读取一次快照（由调用方接入真实 DOM/URL） */
  readSnapshot: (spec: BrowserExpectSpec) => Promise<BrowserExpectSnapshot>;
  /** 总超时预算（毫秒） */
  timeoutMs: number;
  /** 轮询间隔（毫秒，缺省 100） */
  pollMs?: number;
  /** 中止信号，用于取消等待 */
  signal?: AbortSignal;
}

/** 从参数中读取首个命中的原始值 */
function readArg(args: Record<string, unknown>, ...keys: string[]): unknown {
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(args, key)) {
      return args[key];
    }
  }
  return undefined;
}

/** 读取字符串参数（非字符串按缺省） */
function readString(args: Record<string, unknown>, ...keys: string[]): string | undefined {
  const raw = readArg(args, ...keys);
  return typeof raw === "string" ? raw : undefined;
}

/** 读取数值参数（接受 number 与数字字符串，非法按缺省） */
function readNumber(args: Record<string, unknown>, ...keys: string[]): number | undefined {
  const raw = readArg(args, ...keys);
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return raw;
  }
  if (typeof raw === "string" && raw.trim() !== "") {
    const parsed = Number(raw);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return undefined;
}

/** 截断过长文本，避免失败原因淹没日志 */
function truncate(raw: string, max = 200): string {
  return raw.length > max ? `${raw.slice(0, max)}...` : raw;
}

/** 解析 URL 期望：支持 `/pattern/flags` 或直接正则文本 */
function parseBrowserExpectRegex(text: string): RegExp {
  let pattern = text;
  let flags = "";
  if (text.length > 2 && text.startsWith("/")) {
    const lastSlash = text.lastIndexOf("/");
    if (lastSlash > 0) {
      pattern = text.slice(1, lastSlash);
      flags = text.slice(lastSlash + 1);
    }
  }
  return new RegExp(pattern, flags);
}

/**
 * 解析 act 的期望；未知类型或缺失必需值直接抛出明确错误
 * @param args 工具原始参数
 */
export function parseBrowserExpectSpec(args: Record<string, unknown>): BrowserExpectSpec {
  const rawType = readString(args, "expect");
  if (!rawType) {
    throw new Error(
      `expect is required for act (${BROWSER_EXPECT_TYPES.join("/")})`,
    );
  }
  if (!BROWSER_EXPECT_TYPES.includes(rawType as BrowserExpectType)) {
    throw new Error(`unknown expect "${rawType}"`);
  }
  const type = rawType as BrowserExpectType;
  const text = readString(args, "expected_text", "expectedText");
  const count = readNumber(args, "expected_count", "expectedCount");
  switch (type) {
    case "has_text":
      if (text === undefined) {
        throw new Error("expected_text required for has_text");
      }
      return { type, text };
    case "has_value":
      if (text === undefined) {
        throw new Error("expected_text required for has_value");
      }
      return { type, text };
    case "url_matches": {
      if (!text) {
        throw new Error("expected_text (regex) required for url_matches");
      }
      let regex: RegExp;
      try {
        regex = parseBrowserExpectRegex(text);
      } catch {
        throw new Error(`invalid url_matches regex "${text}"`);
      }
      return { type, text, regex };
    }
    case "has_count":
      if (count === undefined) {
        throw new Error("expected_count required for has_count");
      }
      return { type, count };
    case "visible":
    default:
      return { type };
  }
}

/**
 * 按快照判定一次期望是否满足（纯函数，不做等待）。
 * @param spec 期望规格
 * @param snapshot 当前快照
 */
export function evaluateBrowserExpect(
  spec: BrowserExpectSpec,
  snapshot: BrowserExpectSnapshot,
): BrowserExpectResult {
  if (snapshot.error) {
    return { ok: false, reason: snapshot.error };
  }
  switch (spec.type) {
    case "visible":
      return snapshot.visible === true
        ? { ok: true, reason: "element is visible" }
        : { ok: false, reason: "expected element to be visible" };
    case "has_text": {
      const actual = snapshot.text ?? "";
      return actual.includes(spec.text ?? "")
        ? { ok: true, reason: "text matched" }
        : {
            ok: false,
            reason: `expected text to contain "${spec.text}", actual "${truncate(actual)}"`,
          };
    }
    case "has_value":
      return snapshot.value === spec.text
        ? { ok: true, reason: "value matched" }
        : {
            ok: false,
            reason: `expected value "${spec.text}", actual "${truncate(snapshot.value ?? "")}"`,
          };
    case "has_count":
      return snapshot.count === spec.count
        ? { ok: true, reason: "count matched" }
        : { ok: false, reason: `expected count ${spec.count}, actual ${snapshot.count}` };
    case "url_matches": {
      const ok = spec.regex !== undefined && spec.regex.test(snapshot.url);
      return ok
        ? { ok: true, reason: "url matched" }
        : {
            ok: false,
            reason: `expected url to match /${spec.text}/, actual "${snapshot.url}"`,
          };
    }
    default:
      return { ok: false, reason: `unknown expect "${String(spec.type)}"` };
  }
}

/** 可被中止信号提前结束的休眠 */
function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(finish, ms);
    function finish(): void {
      clearTimeout(timer);
      signal?.removeEventListener("abort", finish);
      resolve();
    }
    signal?.addEventListener("abort", finish, { once: true });
  });
}

/**
 * 在超时/中止前持续轮询快照，直到满足期望或预算耗尽。
 * @param options 轮询选项
 */
export async function waitForBrowserExpect(
  options: BrowserExpectWaitOptions,
): Promise<BrowserExpectResult> {
  const { spec, readSnapshot, timeoutMs, signal } = options;
  const pollMs = Math.max(1, Math.floor(options.pollMs ?? 100));
  const budget = Math.max(1, Math.floor(timeoutMs));
  const startedAt = Date.now();
  let last: BrowserExpectResult = { ok: false, reason: "expectation not evaluated" };
  for (;;) {
    if (signal?.aborted) {
      return { ok: false, reason: "expectation aborted" };
    }
    let snapshot: BrowserExpectSnapshot;
    try {
      snapshot = await readSnapshot(spec);
    } catch (error) {
      snapshot = {
        url: "",
        visible: null,
        text: null,
        value: null,
        count: null,
        error: error instanceof Error ? error.message : String(error),
      };
    }
    last = evaluateBrowserExpect(spec, snapshot);
    if (last.ok) {
      return last;
    }
    const elapsed = Date.now() - startedAt;
    if (elapsed >= budget) {
      return { ok: false, reason: `timed out after ${budget}ms: ${last.reason}` };
    }
    await sleep(Math.min(pollMs, budget - elapsed), signal);
  }
}
