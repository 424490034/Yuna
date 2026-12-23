/**
 * webview 文档组装：sandbox、CSP、内部 API 引导脚本与文档注入。
 * 纯字符串处理，便于测试；iframe 生命周期在 webviewElement 中维护。
 */

import { rewriteWebviewResourceUrls } from '../../utils/webviewRegistry';

/** 官方 iframe sandbox 令牌全集（内容未显式关闭脚本/表单时全部启用） */
export const WEBVIEW_SANDBOX_TOKENS = [
  'allow-scripts',
  'allow-same-origin',
  'allow-forms',
  'allow-pointer-lock',
  'allow-downloads',
] as const;

/** 官方通用 CSP 源 */
export const WEBVIEW_GENERIC_CSP_SOURCE = "'self' https://*.vscode-cdn.net";

/** 宿主发往 iframe 的消息包裹键 */
export const WEBVIEW_HOST_MESSAGE_KEY = '__ideWebviewHostMessage';

/** iframe 发往宿主的事件名键 */
export const WEBVIEW_EVENT_KEY = '__ideWebviewEvent';

/** sandbox 生成入参 */
export interface WebviewSandboxOptions {
  /** 是否允许脚本（缺省允许） */
  allowScripts?: boolean;
  /** 是否允许表单（缺省允许） */
  allowForms?: boolean;
}

/** 生成 iframe sandbox 属性值 */
export function buildWebviewSandbox(options: WebviewSandboxOptions = {}): string {
  return WEBVIEW_SANDBOX_TOKENS.filter((token) => {
    if (token === 'allow-scripts') {
      return options.allowScripts !== false;
    }
    if (token === 'allow-forms') {
      return options.allowForms !== false;
    }
    return true;
  }).join(' ');
}

/** CSP 生成入参 */
export interface WebviewCspOptions {
  /** 资源来源（缺省为通用 CSP 源） */
  cspSource?: string;
  /** 是否允许脚本 */
  allowScripts: boolean;
  /** 是否允许表单 */
  allowForms: boolean;
  /** 是否允许 eval（内联打包产物可能需要） */
  allowEval?: boolean;
}

/** 组装默认 CSP（扩展自带 CSP 时不注入） */
export function buildWebviewCsp(options: WebviewCspOptions): string {
  const cspSource = options.cspSource ?? WEBVIEW_GENERIC_CSP_SOURCE;
  const scriptSource = options.allowScripts
    ? `${cspSource} 'unsafe-inline'${options.allowEval ? " 'unsafe-eval'" : ''}`
    : "'none'";
  const formSource = options.allowForms ? '*' : "'none'";
  return [
    "default-src 'none'",
    `img-src ${cspSource} data: blob: file:`,
    `media-src ${cspSource} data: blob: file:`,
    `font-src ${cspSource} data: file:`,
    `style-src ${cspSource} 'unsafe-inline'`,
    `script-src ${scriptSource}`,
    `connect-src ${cspSource} data: blob: file:`,
    `form-action ${formSource}`,
  ].join('; ');
}

/** 内部 API 引导脚本入参 */
export interface WebviewApiScriptInput {
  /** 初始状态（JSON 值） */
  state?: unknown;
  /** 父窗口来源 */
  parentOrigin: string;
  /** 是否允许重复获取 API 实例 */
  allowMultipleAcquire?: boolean;
}

/** 生成 acquireVsCodeApi 引导脚本（置于扩展脚本之前） */
export function buildWebviewApiScript(input: WebviewApiScriptInput): string {
  const targetOrigin = input.parentOrigin && input.parentOrigin !== 'null' ? input.parentOrigin : '*';
  const stateLiteral = serializeJson(input.state);
  const multiple = input.allowMultipleAcquire === true ? 'true' : 'false';
  const script = `(function(){
  var hostMessageKey = ${JSON.stringify(WEBVIEW_HOST_MESSAGE_KEY)};
  var eventKey = ${JSON.stringify(WEBVIEW_EVENT_KEY)};
  var targetOrigin = ${JSON.stringify(targetOrigin)};
  var state = ${stateLiteral};
  var multiple = ${multiple};
  var acquired = 0;
  function send(eventName, payload) {
    var data = {};
    data[eventKey] = eventName;
    if (payload) {
      for (var key in payload) {
        if (Object.prototype.hasOwnProperty.call(payload, key)) {
          data[key] = payload[key];
        }
      }
    }
    try { window.parent.postMessage(data, targetOrigin); } catch (error) {}
  }
  function acquire() {
    if (!multiple && acquired > 0) {
      throw new Error('An instance of the VS Code API has already been acquired');
    }
    acquired += 1;
    return {
      postMessage: function(message) { send('message', { message: message }); },
      getState: function() { return state; },
      setState: function(next) { state = next; send('state', { state: next }); }
    };
  }
  window.acquireVsCodeApi = acquire;
  window.addEventListener('message', function(event) {
    var data = event.data;
    if (data && data[hostMessageKey]) {
      window.dispatchEvent(new MessageEvent('message', { data: data.message }));
    }
  });
  window.addEventListener('focus', function() { send('focus'); });
  window.addEventListener('blur', function() { send('blur'); });
  send('ready');
})();`;
  return `<script>${script}</script>`;
}

/** 文档组装入参 */
export interface WebviewDocumentInput {
  /** 扩展提供的 HTML */
  html: string;
  /** 文档标题 */
  title?: string;
  /** 是否允许脚本 */
  allowScripts: boolean;
  /** 是否允许表单 */
  allowForms: boolean;
  /** 资源来源 */
  cspSource?: string;
  /** 初始状态 */
  state?: unknown;
  /** 父窗口来源 */
  parentOrigin: string;
  /** 是否允许重复获取 API 实例 */
  allowMultipleAcquire?: boolean;
  /** 资源地址解析器 */
  resolveResourceUrl?: (url: string) => string;
}

/** 组装 iframe srcdoc：资源改写 + 引导脚本 + 缺失 CSP 时补默认 CSP + 标题 */
export function buildWebviewDocument(input: WebviewDocumentInput): string {
  const rewritten = input.resolveResourceUrl
    ? rewriteWebviewResourceUrls(input.html, input.resolveResourceUrl)
    : input.html;
  const chunks: string[] = [];
  if (input.allowScripts) {
    chunks.push(
      buildWebviewApiScript({
        state: input.state,
        parentOrigin: input.parentOrigin,
        allowMultipleAcquire: input.allowMultipleAcquire,
      }),
    );
  }
  if (!hasCspMeta(rewritten)) {
    const csp = buildWebviewCsp({
      cspSource: input.cspSource,
      allowScripts: input.allowScripts,
      allowForms: input.allowForms,
    });
    chunks.push(`<meta http-equiv="Content-Security-Policy" content="${escapeAttribute(csp)}">`);
  }
  if (input.title && !hasTitle(rewritten)) {
    chunks.push(`<title>${escapeHtml(input.title)}</title>`);
  }
  return injectIntoHead(rewritten, chunks.join(''));
}

/** 文档是否已声明 CSP */
function hasCspMeta(html: string): boolean {
  return /<meta[^>]+content-security-policy/i.test(html);
}

/** 文档是否已有标题 */
function hasTitle(html: string): boolean {
  return /<title[\s>]/i.test(html);
}

/** 把注入片段放到 head 起始处（无 head 时补 head，无 html 时前置） */
function injectIntoHead(html: string, injection: string): string {
  if (!injection) {
    return html;
  }
  const headMatch = /<head[^>]*>/i.exec(html);
  if (headMatch) {
    const index = headMatch.index + headMatch[0].length;
    return `${html.slice(0, index)}${injection}${html.slice(index)}`;
  }
  const htmlMatch = /<html[^>]*>/i.exec(html);
  if (htmlMatch) {
    const index = htmlMatch.index + htmlMatch[0].length;
    return `${html.slice(0, index)}<head>${injection}</head>${html.slice(index)}`;
  }
  return `${injection}${html}`;
}

/** JSON 字面量序列化（不可序列化时回退 undefined） */
function serializeJson(value: unknown): string {
  if (value === undefined) {
    return 'undefined';
  }
  try {
    return JSON.stringify(value) ?? 'undefined';
  } catch {
    return 'undefined';
  }
}

/** HTML 文本转义 */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** HTML 属性转义 */
function escapeAttribute(value: string): string {
  return escapeHtml(value).replace(/"/g, '&quot;');
}
