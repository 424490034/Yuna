// info 本地模型网关服务启动工具：端口冲突时递增重试

import {
  pickLocalModelGatewayPort,
  type LocalModelGatewayConfig,
} from '../../../../../shared/ide/localModelGateway';
import type { LocalGatewayFailoverState } from './localGatewayFailover';
import { LocalGatewayServer } from './LocalGatewayServer';

// info 端口冲突重试次数
const PORT_RETRY_LIMIT = 20;

// info 判断错误是否为端口占用
function isAddressInUseError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /EADDRINUSE|address already in use/i.test(message);
}

// info 启动结果
export interface StartedGatewayServer {
  // info 已启动服务实例
  server: LocalGatewayServer;
  // info 实际监听端口
  port: number;
}

// info 启动服务并在端口冲突时递增重试
export async function startGatewayServerWithRetry(
  config: LocalModelGatewayConfig,
  usedPorts: Set<number>,
  failoverState: LocalGatewayFailoverState,
): Promise<StartedGatewayServer> {
  // info 起始端口：优先已有端口
  let port = config.port || pickLocalModelGatewayPort(usedPorts);
  for (let attempt = 0; attempt < PORT_RETRY_LIMIT; attempt += 1) {
    const server = new LocalGatewayServer();
    try {
      await server.start({
        gatewayId: config.id,
        gatewayName: config.name,
        providers: config.providers,
        protocol: config.protocol,
        apiKey: config.apiKey,
        lanEnabled: config.lanEnabled,
        failoverState,
        port,
      });
      return { server, port };
    } catch (error) {
      await server.stop().catch(() => undefined);
      if (!isAddressInUseError(error)) throw error;
      usedPorts.add(port);
      port = pickLocalModelGatewayPort(usedPorts);
    }
  }
  throw new Error('No available port for local model gateway');
}
