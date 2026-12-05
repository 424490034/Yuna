// info 编码 CLI 与本地模型网关入站协议的兼容映射（渲染层过滤与主进程校验共用）

import { CodeCli } from '../types/codeCli';
import {
  LOCAL_MODEL_GATEWAY_PROTOCOLS,
  type LocalModelGatewayProtocol,
} from './localModelGateway';

// info 全部入站协议（Pi / OpenCode 可接受任意协议）
const ALL_PROTOCOLS: readonly LocalModelGatewayProtocol[] =
  LOCAL_MODEL_GATEWAY_PROTOCOLS;

// info 工具 → 可接受的网关入站协议
export const CLI_TOOL_GATEWAY_PROTOCOLS: Record<
  string,
  readonly LocalModelGatewayProtocol[]
> = {
  [CodeCli.CLAUDE_CODE]: ['anthropic-messages'],
  [CodeCli.OPENAI_CODEX]: ['openai-responses'],
  [CodeCli.ANTIGRAVITY_CLI]: ['gemini'],
  [CodeCli.OPEN_CODE]: ALL_PROTOCOLS,
  [CodeCli.QWEN_CODE]: ['openai-chat'],
  [CodeCli.KIMI_CODE]: ['openai-chat'],
  [CodeCli.PI]: ALL_PROTOCOLS,
  [CodeCli.HERMES]: ['anthropic-messages', 'openai-chat'],
  [CodeCli.DEEPSEEK_HARNESS]: ['anthropic-messages', 'openai-chat'],
  [CodeCli.MINIMAX_CODE]: ['anthropic-messages', 'openai-chat'],
};

// info 获取工具可接受的网关协议（未知工具返回 null 表示不限制）
export function getCliToolGatewayProtocols(
  toolId: string,
): readonly LocalModelGatewayProtocol[] | null {
  return CLI_TOOL_GATEWAY_PROTOCOLS[toolId] ?? null;
}

// info 判断网关入站协议是否与工具兼容
export function isGatewayProtocolCompatibleWithCli(
  toolId: string,
  protocol: LocalModelGatewayProtocol,
): boolean {
  const protocols = getCliToolGatewayProtocols(toolId);
  return protocols ? protocols.includes(protocol) : true;
}
