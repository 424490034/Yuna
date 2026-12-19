// info 本地 API 网关运行时解析（中性模块）
// info 供 codeCli 等保留模块复用，避免反向依赖具体运行时目录

import { aiLogger } from '../../logger';
import { ensureGatewayApiKey } from './apiKeyStore';

// info 全局 ApiGatewayService 单例实例
let apiGatewayServiceInstance:
  import('./ApiGatewayService').ApiGatewayService | null = null;

// info 确保网关运行时已启动
// info 当路由决策为 gateway 时，调用此函数启动本地 ApiGateway HTTP 服务
// info 返回网关的 baseUrl 和 apiKey，注入到 SDK 环境变量
export async function resolveApiGatewayRuntime(): Promise<{
  baseUrl: string;
  apiKey: string;
} | null> {
  // info 懒加载 ApiGatewayService，避免循环依赖
  if (!apiGatewayServiceInstance) {
    const { ApiGatewayService } = await import('./ApiGatewayService');
    apiGatewayServiceInstance = new ApiGatewayService();
  }

  // info 确保网关已启动
  if (!apiGatewayServiceInstance.isRunning()) {
    aiLogger.info('[ApiGatewayRuntime] 启动 ApiGateway 服务');
    await apiGatewayServiceInstance.start();
  }

  const host = apiGatewayServiceInstance.getHost();
  const port = apiGatewayServiceInstance.getPort();

  // info 网关 API Key：优先复用 GATEWAY_API_KEY，否则读取持久化 key（首次自动生成），
  // info 与网关中间件 auth.ts 同域校验，避免未配置时网关模式全部 401
  const apiKey = ensureGatewayApiKey();

  aiLogger.info('[ApiGatewayRuntime] ApiGateway 已就绪', { host, port });

  return {
    baseUrl: `http://${host}:${port}`,
    apiKey,
  };
}

// info 只读获取网关运行时信息（不主动启动服务，供列表展示）
export async function peekApiGatewayRuntime(): Promise<{
  baseUrl: string;
  apiKey: string;
  running: boolean;
}> {
  if (!apiGatewayServiceInstance) {
    const { ApiGatewayService } = await import('./ApiGatewayService');
    apiGatewayServiceInstance = new ApiGatewayService();
  }
  const host = apiGatewayServiceInstance.getHost();
  const port = apiGatewayServiceInstance.getPort();
  return {
    baseUrl: `http://${host}:${port}`,
    apiKey: ensureGatewayApiKey(),
    running: apiGatewayServiceInstance.isRunning(),
  };
}
