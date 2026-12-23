// 通用 feature 信封壳：按 adapter.threadScope / surface 预设为 chat 通道注入 featureType 与 featureContext
import type { AgentChatThreadScope } from '../types/surface';

// 平台 yuna 壳类型（preload 或平台壳安装后才有值）
export type AgentChatShell = NonNullable<Window['yunaShell']>;

// 需要携带信封的 chat 通道（位置参数通道不参与）
const ENVELOPE_CHANNELS: ReadonlySet<string> = new Set([
  'chat:send',
  'queue:enqueue',
  'chat:editResend',
  'chat:continue',
]);

// 判断值是否为普通对象（仅对象字面量参与信封合并）
function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// 读取会话域上下文的入参
export interface CreateAgentChatEnvelopeShellOptions {
  // 逐轮发送时实时读取会话域（缺省返回 undefined 则原样透传）
  getScope: () => AgentChatThreadScope | undefined;
}

// 用信封壳包装平台壳：仅拦截 chat/queue 通道，其余通道原样透传
export function createAgentChatEnvelopeShell(
  baseShell: AgentChatShell,
  options: CreateAgentChatEnvelopeShellOptions,
): AgentChatShell {
  // 信封壳：保留原壳全部能力，只替换 invoke
  const shell: AgentChatShell = {
    ...baseShell,
    invoke: (channel: string, ...args: unknown[]): Promise<unknown> => {
      // 非信封通道或首参不是对象时原样透传（args 位置语义不变）
      if (!ENVELOPE_CHANNELS.has(channel) || !isPlainRecord(args[0])) {
        return baseShell.invoke(channel, ...args);
      }
      // 读取本轮会话域；显式 featureType 覆盖调用方，缺省不注入 featureContext
      const scope = options.getScope();
      if (!scope || (!scope.featureType && !scope.featureContext)) {
        return baseShell.invoke(channel, ...args);
      }
      // 构造信封载荷：先保留调用方载荷，再覆盖域字段
      const payload: Record<string, unknown> = { ...args[0] };
      if (scope.featureType) {
        payload.featureType = scope.featureType;
      }
      if (scope.featureContext) {
        payload.featureContext = scope.featureContext;
      } else {
        delete payload.featureContext;
      }
      return baseShell.invoke(channel, payload, ...args.slice(1));
    },
  };
  return shell;
}
