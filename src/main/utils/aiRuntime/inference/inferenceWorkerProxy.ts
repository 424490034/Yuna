// info 推理 Worker HTTP(S) 代理配置
// info 推理 Worker 运行在独立的 V8 隔离中,主进程的 Undici dispatcher 不会被继承
// info 因此 Worker 启动时必须显式读取环境变量并配置全局 dispatcher
// info 配置来源:NodeProxyController 在主进程启动时写入的环境变量(http_proxy/https_proxy/no_proxy)

// info Node 模块导入(提供 createRequire,用于定位主项目依赖)
import { createRequire } from 'node:module';

// info Undici 类型导入(供类型断言使用)
import type * as Undici from 'undici';

// info 推理 Worker 代理配置结果
// info 不同状态对应不同处理方式:
// info   - direct: 无代理,直连
// info   - configured: 已配置 HTTP(S) 代理,proxyOrigins 列出代理源
// info   - unsupported: 仅 SOCKS 代理(本模块不支持,需要外部处理)
// info   - failed: 配置过程抛出异常,error 包含失败原因
export type InferenceWorkerProxyConfiguration =
  | { status: 'direct' }
  | {
      status: 'configured';
      // info 已配置的代理源(origin 列表,去重)
      proxyOrigins: string[];
      // info 是否配置了 no_proxy 旁路规则
      bypassRulesConfigured: boolean;
    }
  | { status: 'unsupported'; protocol: 'socks' }
  | { status: 'failed'; error: string };

// info 在推理 Worker 内配置 HTTP(S) 代理
// info 调用时机:Worker 启动后、首次发起网络请求前
// info 参数 appPath 用于通过 createRequire 定位主项目的 undici 实例(避免 Worker 自身的依赖隔离)
// info 返回:配置结果状态(调用方按状态决定后续行为)
export function configureInferenceWorkerProxy(
  appPath?: string,
): InferenceWorkerProxyConfiguration {
  // info 读取 HTTP/HTTPS 代理环境变量(同时支持小写和大写)
  const httpProxy = process.env.http_proxy ?? process.env.HTTP_PROXY;
  const httpsProxy = process.env.https_proxy ?? process.env.HTTPS_PROXY;

  // info 无 HTTP/HTTPS 代理时,检查 SOCKS 代理(本模块不支持 SOCKS,需调用方自行降级)
  if (!httpProxy && !httpsProxy) {
    const socksProxy = process.env.socks_proxy ?? process.env.SOCKS_PROXY;
    return socksProxy
      ? { status: 'unsupported', protocol: 'socks' }
      : { status: 'direct' };
  }

  try {
    // info 通过 createRequire 定位主项目的 undici(Worker 自身可能未安装)
    const projectRequire = createRequire((appPath || process.cwd()) + '/');
    const { EnvHttpProxyAgent, setGlobalDispatcher } = projectRequire('undici') as typeof Undici;

    // info 设置全局 dispatcher,Undici 会自动从环境变量读取代理配置
    setGlobalDispatcher(new EnvHttpProxyAgent());

    // info 提取去重后的代理源列表(用于调用方诊断/日志)
    const proxyOrigins = [
      ...new Set(
        [httpProxy, httpsProxy]
          .filter((url): url is string => Boolean(url))
          .map((url) => new URL(url).origin),
      ),
    ];

    return {
      status: 'configured',
      proxyOrigins,
      // info no_proxy 环境变量存在时表示已配置旁路规则
      bypassRulesConfigured: Boolean(process.env.no_proxy ?? process.env.NO_PROXY),
    };
  } catch (error) {
    // info 配置失败时返回 failed 状态,调用方可选择直连或上报错误
    return {
      status: 'failed',
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

// info Worker eval 源码片段：在 Worker 内配置 undici 代理（Worker 不继承主进程 dispatcher）
// info HTTP/HTTPS 走 undici EnvHttpProxyAgent；SOCKS 走注入的 createSocksProxyDispatcher
export const inferenceWorkerProxySource = `
let workerFetchImpl = null

function configureInferenceWorkerProxy(proxy) {
  // info 每次初始化重置，避免设置变更后残留旧代理通道
  workerFetchImpl = null
  try {
    const { createRequire } = require('node:module')
    const projectRequire = createRequire((appPath || process.cwd()) + '/')
    if (proxy && proxy.url) {
      const rawUrl = String(proxy.url)
      const schemeMatch = /^([a-z][a-z0-9+.-]*):\\/\\//i.exec(rawUrl)
      const scheme = schemeMatch ? schemeMatch[1].toLowerCase() : 'http'
      const rules = Array.isArray(proxy.noProxyRules) ? proxy.noProxyRules : []
      if (scheme.indexOf('socks') === 0) {
        const { Agent, setGlobalDispatcher, fetch: undiciFetch } = projectRequire('undici')
        const dispatcher = createSocksProxyDispatcher({
          Agent,
          net: require('node:net'),
          tls: require('node:tls'),
        }, rawUrl, rules)
        setGlobalDispatcher(dispatcher)
        workerFetchImpl = (input, init) => undiciFetch(input, Object.assign({}, init, { dispatcher }))
        return
      }
      const url = schemeMatch ? rawUrl : 'http://' + rawUrl
      process.env.http_proxy = url
      process.env.https_proxy = url
      process.env.HTTP_PROXY = url
      process.env.HTTPS_PROXY = url
      const noProxy = rules.join(',')
      if (noProxy) {
        process.env.no_proxy = noProxy
        process.env.NO_PROXY = noProxy
      }
    }
    const httpProxy = process.env.http_proxy ?? process.env.HTTP_PROXY
    const httpsProxy = process.env.https_proxy ?? process.env.HTTPS_PROXY
    if (!httpProxy && !httpsProxy) return
    const { EnvHttpProxyAgent, setGlobalDispatcher, fetch: undiciFetch } = projectRequire('undici')
    const dispatcher = new EnvHttpProxyAgent()
    setGlobalDispatcher(dispatcher)
    workerFetchImpl = (input, init) => undiciFetch(input, Object.assign({}, init, { dispatcher }))
  } catch (error) {
    console.warn('[inference-worker] 代理配置失败，回退直连', error)
  }
}
`;
