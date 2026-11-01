/**
 * HTTP RPC 封装：chat / settings / terminal / git / workspace / mcp / content-search 统一 POST 调用
 * 端口一律取 ready-ide.json 的 servePort，禁止硬编码
 */

/** RPC 域 → 接口路径映射（与 nodeServer 路由声明一一对应） */
const ENDPOINTS = {
  chat: '/api/ide/chat/rpc',
  settings: '/api/ide/settings/rpc',
  terminal: '/api/ide/terminal/rpc',
  git: '/api/ide/git/rpc',
  workspace: '/api/ide/workspace/rpc',
  mcp: '/api/ide/mcp/rpc',
  search: '/api/ide/content-search/rpc',
};

/** 单次请求超时（毫秒） */
const RPC_TIMEOUT_MS = 60_000;

/** 解开外层包裹：部分响应带 data 壳，无 ok 键时才解包 */
function unwrap(json) {
  if (json && typeof json === 'object' && !('ok' in json) && 'data' in json && json.data && typeof json.data === 'object') {
    return json.data;
  }
  return json;
}

/**
 * 创建 RPC 客户端
 * @param {{ servePort: number, winId: string }} opts 端口与窗口身份
 * @returns 绑定域方法的客户端
 */
export function createRpc({ servePort, winId }) {
  /** 向指定域发 POST 请求 */
  const raw = async (domain, body) => {
    const url = `http://127.0.0.1:${servePort}${ENDPOINTS[domain]}`;
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...body, yunaWinId: winId }),
      signal: AbortSignal.timeout(RPC_TIMEOUT_MS),
    });
    if (!resp.ok) {
      throw new Error(`RPC HTTP ${resp.status} @ ${domain} action=${body.action ?? ''}`);
    }
    let json;
    try {
      json = await resp.json();
    } catch {
      throw new Error(`RPC 响应非 JSON @ ${domain} action=${body.action ?? ''}`);
    }
    return unwrap(json);
  };

  /** 通用域调用（args 元组形态） */
  const call = (domain) => (action, args = []) => raw(domain, { action, args });

  /** settings 域专用（body 直传 settings/scope 字段，非 args 元组） */
  const settings = (action, extra = {}) => raw('settings', { action, ...extra });

  /** 换一个窗口身份得到新客户端（多窗口用例：win2） */
  const withWin = (otherWinId) => createRpc({ servePort, winId: otherWinId });

  return {
    winId,
    servePort,
    raw,
    chat: call('chat'),
    git: call('git'),
    workspace: call('workspace'),
    terminal: call('terminal'),
    mcp: call('mcp'),
    search: call('search'),
    settings,
    withWin,
  };
}
