// info 扣留页面识别：Chrome 因页面类型让其他扩展无法附加时，判断标签停留的页面种类
// info 用于 relay 标签分类：PDF 查看器、其他扩展页、浏览器自身页面或页面内他扩展 frame

/** Chrome 内置 PDF 查看器扩展 id（PDF 渲染在自身扩展 origin 的 frame 内） */
const PDF_VIEWER_EXTENSION_ID = 'mhjfbmdgcfjbbpaeojofohoefgiehjai';
/** chrome.debugger 永不附加的页面；relay 从发现列表中隐藏 */
const BROWSER_PAGE_URL = /^(chrome|devtools|edge|view-source|chrome-untrusted|chrome-search):/i;
/** 以 .pdf 结尾的路径 */
const PDF_PATH = /\.pdf$/i;
/** Chrome 在其他扩展 frame（如密码管理器内联菜单）存在时拒绝附加的报文 */
const FOREIGN_FRAME_REFUSAL = /chrome-extension:\/\/ URL of different extension/i;

/**
 * 扣留种类：pdf（Chrome PDF 查看器）、extension（其他扩展页）、
 * browser（浏览器自身页面 chrome://…）、frame（页面内他扩展 frame）。
 */
export type WithheldKind = 'pdf' | 'extension' | 'browser' | 'frame';

/** 一个被扣留的 relay 标签及其地址 */
export interface WithheldPage {
  kind: WithheldKind;
  url: string;
}

/** 判断是否为 PDF 地址（blob: 也按 PDF 处理） */
function isPdfUrl(url: string): boolean {
  if (url.startsWith('blob:')) return true;
  try {
    return PDF_PATH.test(new URL(url).pathname);
  } catch {
    return false;
  }
}

/** 仅凭 scheme 判断地址是否为 Chrome 不允许其他扩展附加的页面 */
function pageKindOf(url: string): WithheldKind | undefined {
  if (url.startsWith(`chrome-extension://${PDF_VIEWER_EXTENSION_ID}/`)) return 'pdf';
  if (/^chrome-extension:/i.test(url)) return 'extension';
  if (BROWSER_PAGE_URL.test(url)) return 'browser';
  return undefined;
}

/**
 * 判断地址为 url、以 refusal 报文（relay 上报）拒绝附加的标签为何被扣留：
 * 仅当页面本身是原因时返回，以便离开该页面后可再次附加。
 */
export function withheldPage(url: string, refusal?: string): WithheldPage | undefined {
  const kind = pageKindOf(url);
  if (kind) return { kind, url };
  if (refusal === undefined || !FOREIGN_FRAME_REFUSAL.test(refusal)) return undefined;
  return { kind: refusal.includes(PDF_VIEWER_EXTENSION_ID) || isPdfUrl(url) ? 'pdf' : 'frame', url };
}

/** 仅凭 url 判断标签被 detach 时停留的页面；普通页面返回 undefined */
export function detachedToPage(url: string | undefined): WithheldPage | undefined {
  if (!url) return undefined;
  const kind = pageKindOf(url) ?? (isPdfUrl(url) ? 'pdf' : undefined);
  return kind ? { kind, url } : undefined;
}

/** 去掉查询、片段与账号信息后的地址（签名链接里的令牌不外泄）；无内容时为空串 */
function atUrl(url: string): string {
  let shown: string;
  try {
    const parsed = new URL(url);
    parsed.username = '';
    parsed.password = '';
    parsed.hash = '';
    if (!parsed.host && parsed.protocol !== 'file:' && parsed.protocol !== 'about:') {
      shown = parsed.protocol;
    } else {
      parsed.search = '';
      shown = parsed.toString();
    }
  } catch {
    shown = url.split(/[?#]/, 1)[0] ?? '';
  }
  return /^[a-z][a-z0-9+.-]*:$/i.test(shown) ? '' : ` at ${shown}`;
}

/** 扣留页面的可读描述 */
export function describeWithheldPage(page: WithheldPage): string {
  switch (page.kind) {
    case 'pdf':
      return `Chrome's PDF viewer${atUrl(page.url)}`;
    case 'extension':
      return `another extension's page${atUrl(page.url)}`;
    case 'browser':
      return `the browser's own page${atUrl(page.url)}`;
    case 'frame':
      return `a page${atUrl(page.url)} that holds another extension's frame (such as a password manager's inline autofill menu) or Chrome's PDF viewer`;
  }
}

/** PDF 被扣留时的替代获取提示 */
export const PDF_FETCH_HINT = 'to save the PDF, call tab.fetchFile(url) on a tab the assistant drives';
