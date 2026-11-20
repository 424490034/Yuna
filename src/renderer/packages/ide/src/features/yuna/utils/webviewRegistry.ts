/**
 * webview 注册表与纯逻辑工具：面板/视图实例归档、消息来源校验、asWebviewUri 资源地址还原。
 * 本模块不触碰 DOM 与官方运行时，便于单独测试。
 */

/** webview 实例种类 */
export type IdeWebviewEntryKind = 'panel' | 'view';

/** 注册表条目 */
export interface IdeWebviewEntry<TWebview = unknown> {
  /** 实例 id（面板句柄 / 视图类型） */
  readonly id: string;
  /** 实例种类 */
  readonly kind: IdeWebviewEntryKind;
  /** 扩展声明的视图类型 */
  readonly viewType: string;
  /** 展示标题 */
  title: string;
  /** webview 实例 */
  webview: TWebview;
  /** 当前是否可见 */
  visible: boolean;
}

/** webview 实例注册表（面板与视图共用，按 id 与视图类型双向检索） */
export class IdeWebviewRegistry<TWebview = unknown> {
  /** 实例表 */
  private readonly entries = new Map<string, IdeWebviewEntry<TWebview>>();

  /** 变更监听集合 */
  private readonly listeners = new Set<() => void>();

  /** 注册实例（同 id 重复注册直接报错，避免出现两个宿主争用同一句柄） */
  add(entry: IdeWebviewEntry<TWebview>): void {
    if (this.entries.has(entry.id)) {
      throw new Error(`webview 实例已注册：${entry.id}`);
    }
    this.entries.set(entry.id, entry);
    this.emitChange();
  }

  /** 按 id 取实例 */
  get(id: string): IdeWebviewEntry<TWebview> | undefined {
    return this.entries.get(id);
  }

  /** 按视图类型取实例（可选限定种类） */
  getByViewType(viewType: string, kind?: IdeWebviewEntryKind): IdeWebviewEntry<TWebview> | undefined {
    for (const entry of this.entries.values()) {
      if (entry.viewType === viewType && (kind == null || entry.kind === kind)) {
        return entry;
      }
    }
    return undefined;
  }

  /** 列出实例（可选限定种类） */
  list(kind?: IdeWebviewEntryKind): IdeWebviewEntry<TWebview>[] {
    return [...this.entries.values()].filter((entry) => kind == null || entry.kind === kind);
  }

  /** 移除实例并返回原条目 */
  remove(id: string): IdeWebviewEntry<TWebview> | undefined {
    const entry = this.entries.get(id);
    if (!entry) {
      return undefined;
    }
    this.entries.delete(id);
    this.emitChange();
    return entry;
  }

  /** 更新可见性（仅状态变化时通知） */
  setVisible(id: string, visible: boolean): void {
    const entry = this.entries.get(id);
    if (!entry || entry.visible === visible) {
      return;
    }
    entry.visible = visible;
    this.emitChange();
  }

  /** 订阅变更（返回解除函数） */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** 清空实例（测试与卸载场景） */
  clear(): void {
    this.entries.clear();
    this.emitChange();
  }

  /** 广播变更（逐个隔离监听异常） */
  private emitChange(): void {
    for (const listener of [...this.listeners]) {
      try {
        listener();
      } catch {
        /* 单个监听异常不影响其他订阅者 */
      }
    }
  }
}

/** 消息来源校验入参 */
export interface WebviewMessageOriginCheck {
  /** 消息声明的来源 */
  origin: string;
  /** 消息事件源 */
  source: unknown;
  /** 期望的消息事件源（iframe 内容窗口） */
  expectedSource: unknown;
  /** 允许的来源集合 */
  allowedOrigins: readonly string[];
}

/** 校验消息是否来自目标 iframe 且来源在允许集合内 */
export function isAllowedWebviewMessageOrigin(check: WebviewMessageOriginCheck): boolean {
  if (!check.source || check.source !== check.expectedSource) {
    return false;
  }
  return check.allowedOrigins.includes(check.origin);
}

/** webview 资源域名后缀（asWebviewUri 生成的 https 地址） */
export const WEBVIEW_RESOURCE_BASE_HOST = 'vscode-cdn.net';

/** webview 资源根授权域 */
export const WEBVIEW_RESOURCE_AUTHORITY = `vscode-resource.${WEBVIEW_RESOURCE_BASE_HOST}`;

/** 资源地址主机后缀 */
const RESOURCE_HOST_SUFFIX = `.${WEBVIEW_RESOURCE_AUTHORITY}`;

/** 资源地址匹配（asWebviewUri 产物） */
const RESOURCE_URL_PATTERN = /https:\/\/[^\s"'<>]*\.vscode-resource\.vscode-cdn\.net[^\s"'<>]*/gi;

/** 还原编码后的授权段（-xxxx 十六进制转回字符） */
export function decodeWebviewAuthority(authority: string): string {
  return authority.replace(/-([0-9a-f]{4})/g, (_match, code: string) => String.fromCharCode(parseInt(code, 16)));
}

/** 把 asWebviewUri 生成的 https 资源地址还原为原始 URI 串 */
export function resolveWebviewResourceUrl(
  rawUrl: string,
  resolveLocal?: (uri: string) => string,
): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return rawUrl;
  }
  const host = parsed.hostname.toLowerCase();
  if (!host.endsWith(RESOURCE_HOST_SUFFIX)) {
    return rawUrl;
  }
  const encoded = host.slice(0, host.length - RESOURCE_HOST_SUFFIX.length);
  const separator = encoded.indexOf('+');
  if (separator <= 0) {
    return rawUrl;
  }
  const scheme = encoded.slice(0, separator);
  const authority = decodeWebviewAuthority(encoded.slice(separator + 1));
  let path: string;
  try {
    path = decodeURIComponent(parsed.pathname);
  } catch {
    path = parsed.pathname;
  }
  const query = parsed.search;
  const hash = parsed.hash;
  const uri = `${scheme}://${authority}${path}${query}${hash}`;
  if (resolveLocal) {
    return resolveLocal(uri);
  }
  if (scheme === 'file') {
    return `file://${authority}${path}${query}${hash}`;
  }
  return uri;
}

/** 改写 HTML 中的 webview 资源地址（保留其余内容原样） */
export function rewriteWebviewResourceUrls(html: string, resolve: (url: string) => string): string {
  return html.replace(RESOURCE_URL_PATTERN, (match) => {
    try {
      return resolve(match);
    } catch {
      return match;
    }
  });
}
