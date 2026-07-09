// info API 网关公开路由映射
import { PublicNodeIPCServerUrl } from '../../consts/publicRouter';
import { gatewayChatCompletions, gatewayMessages } from '../../server/gateway';

// info OpenAI 兼容端点
const openaiHandler = async (params: {
  requestBody: { body: unknown; headers: Record<string, string> };
  responseBody: {
    setHeader: (key: string, value: string) => void;
    write: (data: string) => void;
    end: (data?: string) => void;
    status: (code: number) => { json: (data: unknown) => void };
  };
}): Promise<void> => {
  return gatewayChatCompletions(params);
};

// info Anthropic 兼容端点
const anthropicHandler = async (params: {
  requestBody: { body: unknown; headers: Record<string, string> };
  responseBody: {
    setHeader: (key: string, value: string) => void;
    write: (data: string) => void;
    end: (data?: string) => void;
    status: (code: number) => { json: (data: unknown) => void };
  };
}): Promise<void> => {
  return gatewayMessages(params);
};

export default {
  [PublicNodeIPCServerUrl.GatewayOpenAI]: openaiHandler,
  [PublicNodeIPCServerUrl.GatewayAnthropic]: anthropicHandler,
};