// info Edge 侧栏 feature 信封：为 yuna chat:send 注入 featureType/featureContext（当前标签页）
// info 仅承载主进程 featureEnvelope 白名单字段，缺失标签页时省略 featureContext

// info 平台 yuna 壳类型（主窗口安装后才有值）
export type YunaShellApi = NonNullable<Window['yunaShell']>;

// info 当前标签页上下文输入（发送时实时读取）
export interface BrowserFeatureContextInput {
  // info 当前激活标签页（无标签时为 null）
  browserTab?: { url?: string; title?: string } | null;
  // info 本轮截图虚拟路径（一次性附加，发送后清空）
  screenshotId?: string | null;
}

// info 标签页上下文（主进程要求 url 与 title 同时存在）
export interface BrowserTabContext {
  // info 标签页地址
  url: string;
  // info 标签页标题（缺失时为空字符串）
  title: string;
}

// info 与主进程 featureContext 同形的 browser 上下文
export interface BrowserFeatureContext {
  // info 当前标签页信息
  browserTab?: BrowserTabContext;
  // info 本轮截图虚拟路径
  screenshotId?: string;
}

// info Edge 特性信封
export interface BrowserFeatureEnvelope {
  // info 特性类型（浏览器域）
  featureType: 'browser';
  // info 特性上下文（无标签时省略）
  featureContext?: BrowserFeatureContext;
}

// info 主进程白名单：标签页 url/title 上限 2000 字符
const BROWSER_TEXT_MAX_CHARS = 2_000;

// info 主进程白名单：截图标识上限 200 字符
const SCREENSHOT_ID_MAX_CHARS = 200;

// info 需要携带信封的 chat 通道（chat:steer 参数为位置参数，不参与）
const ENVELOPE_CHANNELS: ReadonlySet<string> = new Set([
  'chat:send',
  'queue:enqueue',
  'chat:editResend',
  'chat:continue',
]);

// info 判断值是否为普通对象（仅对象字面量参与 envelope 合并）
function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// info 归一化标签页文本：超长返回 null（避免主进程整包拒绝）
function normalizeBrowserText(value: string | undefined): string | null {
  if (typeof value !== 'string' || value.length > BROWSER_TEXT_MAX_CHARS) {
    return null;
  }
  return value;
}

// info 归一化截图标识：非字符串、空白或超长返回 null（避免主进程整包拒绝）
function normalizeScreenshotId(value: string | null | undefined): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > SCREENSHOT_ID_MAX_CHARS) {
    return null;
  }
  return trimmed;
}

// info 组装 browser 特性信封（标签页/截图为空时省略上下文）
export function buildBrowserFeatureEnvelope(
  input: BrowserFeatureContextInput,
): BrowserFeatureEnvelope {
  const tab = input.browserTab;
  // info url 必须非空；title 缺失时以空字符串补齐
  const url = normalizeBrowserText(tab?.url);
  const title = tab?.title === undefined ? '' : normalizeBrowserText(tab.title);
  const screenshotId = normalizeScreenshotId(input.screenshotId);
  const context: BrowserFeatureContext = {};
  if (url !== null && url.trim().length > 0 && title !== null) {
    context.browserTab = { url, title };
  }
  if (screenshotId) {
    context.screenshotId = screenshotId;
  }
  if (!context.browserTab && !context.screenshotId) {
    return { featureType: 'browser' };
  }
  return { featureType: 'browser', featureContext: context };
}

// info 用信封壳包装平台壳：仅拦截 chat/queue 通道，其余通道原样透传
export function createBrowserEnvelopeShell(
  baseShell: YunaShellApi,
  readContext: () => BrowserFeatureContextInput,
): YunaShellApi {
  // info 信封壳：保留原壳全部能力，只替换 invoke
  const shell: YunaShellApi = {
    ...baseShell,
    invoke: (channel: string, ...args: unknown[]): Promise<unknown> => {
      // info 非信封通道原样透传（args 位置语义不变）
      if (!ENVELOPE_CHANNELS.has(channel) || !isPlainRecord(args[0])) {
        return baseShell.invoke(channel, ...args);
      }
      const envelope = buildBrowserFeatureEnvelope(readContext());
      // info 复制调用方载荷后覆盖特性字段，避免残留旧 featureContext
      const payload: Record<string, unknown> = {
        ...args[0],
        featureType: envelope.featureType,
      };
      if (envelope.featureContext) {
        payload.featureContext = envelope.featureContext;
      } else {
        delete payload.featureContext;
      }
      return baseShell.invoke(channel, payload, ...args.slice(1));
    },
  };
  return shell;
}
