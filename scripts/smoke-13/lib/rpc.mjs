// 13 步升级冒烟：nodeServer HTTP RPC 与 Mock 模型设置
import { safeJson } from './util.mjs';

/** RPC 域到接口路径映射 */
const ENDPOINTS = {
  chat: '/api/ide/chat/rpc',
  settings: '/api/ide/settings/rpc',
  terminal: '/api/ide/terminal/rpc',
  git: '/api/ide/git/rpc',
  workspace: '/api/ide/workspace/rpc',
  search: '/api/ide/content-search/rpc',
  browserRelay: '/api/ide/browser-relay/rpc',
};

/** 单次请求超时 */
const RPC_TIMEOUT_MS = 90_000;

/** 解开 data 外壳（仅当顶层无 ok 时） */
function unwrap(json) {
  if (json && typeof json === 'object' && !('ok' in json) && 'data' in json && json.data && typeof json.data === 'object') {
    return json.data;
  }
  return json;
}

/**
 * 创建 RPC 客户端
 * @param {{servePort: number, winId?: string}} options 端口与窗口身份
 */
export function createRpc({ servePort, winId = '' }) {
  /** 向指定域发 POST 请求 */
  const raw = async (domain, body) => {
    // 接口地址
    const url = `http://127.0.0.1:${servePort}${ENDPOINTS[domain]}`;
    // HTTP 响应
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...body, yunaWinId: winId }),
      signal: AbortSignal.timeout(RPC_TIMEOUT_MS),
    });
    // 文本响应
    const text = await response.text();
    if (!response.ok) {
      throw new Error(`RPC HTTP ${response.status} @ ${domain} action=${body.action ?? ''}: ${text.slice(0, 200)}`);
    }
    try {
      return unwrap(JSON.parse(text));
    } catch {
      throw new Error(`RPC 响应非 JSON @ ${domain} action=${body.action ?? ''}: ${text.slice(0, 200)}`);
    }
  };

  /** 通用域调用（args 元组） */
  const call = (domain) => (action, args = []) => raw(domain, { action, args });

  return {
    servePort,
    raw,
    chat: call('chat'),
    git: call('git'),
    workspace: call('workspace'),
    terminal: call('terminal'),
    search: call('search'),
    browserRelay: (action) => raw('browserRelay', { action }),
    settings: (action, extra = {}) => raw('settings', { action, ...extra }),
  };
}

/**
 * 写入 IDE Mock 模型设置，默认模型指向 e2e-mock
 * @param {number} servePort nodeServer 端口
 * @param {string} baseUrl Mock OpenAI 服务地址
 */
export async function configureMockModel(servePort, baseUrl) {
  // 设置响应
  const result = await createRpc({ servePort }).settings('set', {
    settings: {
      models: {
        defaultModel: 'e2e-mock',
        providers: [
          {
            id: 'e2e-mock-provider',
            displayName: 'E2E Mock Provider',
            paradigm: 'openai',
            apiKey: 'sk-e2e-mock',
            baseURL: baseUrl,
          },
        ],
        entries: [
          {
            id: 'e2e-mock',
            providerId: 'e2e-mock-provider',
            displayName: 'E2E Mock Model',
            requestName: 'e2e-mock',
          },
        ],
      },
    },
  });
  if (result?.ok === false) {
    throw new Error(`写入 Mock 模型失败: ${safeJson(result)}`);
  }
}
