// info AgentManager app 特性信封：为 yuna chat:send 标识 app 域并透传智能体身份
// info 主进程按 featureContext.agentId 加载该智能体的提示词/工具/MCP/模型

// info 平台 yuna 壳类型（主窗口安装后才有值）
export type YunaShellApi = NonNullable<Window['yunaShell']>;

// info 智能体上下文输入（渲染层实时提供）
export interface AppFeatureContextInput {
  // info 当前聊天智能体标识（缺省时不注入智能体上下文）
  agentId?: string;
  // info 智能体运行时类型（缺省时不注入）
  agentType?: string;
}

// info 智能体上下文（与主进程 featureEnvelope 白名单一致）
export interface AppFeatureContext {
  // info 智能体标识
  agentId: string;
  // info 智能体运行时类型
  agentType?: string;
}

// info AgentManager 特性信封
export interface AppFeatureEnvelope {
  // info 特性类型（Agent 管理页归属 app 域）
  featureType: 'app';
  // info 智能体上下文（缺失时省略）
  featureContext?: AppFeatureContext;
}

// info 主进程白名单：agentId 上限 500 字符
const AGENT_ID_MAX_CHARS = 500;
// info 主进程白名单：agentType 上限 100 字符
const AGENT_TYPE_MAX_CHARS = 100;

// info 需要携带信封的 chat 通道（chat:steer 参数为位置参数，不参与）
const ENVELOPE_CHANNELS: ReadonlySet<string> = new Set([
  'chat:send',
  'queue:enqueue',
  'chat:editResend',
]);

// info 判断值是否为普通对象（仅对象字面量参与 envelope 合并）
function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// info 归一化可选文本：空白或超长返回 null（超长不截断，避免身份指向错误）
function normalizeOptionalText(value: string | undefined, maxChars: number): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const text = value.trim();
  if (!text || text.length > maxChars) {
    return null;
  }
  return text;
}

// info 构造 app 特性信封（仅携带主进程白名单字段，空值省略）
export function buildAppFeatureEnvelope(
  input: AppFeatureContextInput = {},
): AppFeatureEnvelope {
  const agentId = normalizeOptionalText(input.agentId, AGENT_ID_MAX_CHARS);
  if (!agentId) {
    return { featureType: 'app' };
  }
  const agentType = normalizeOptionalText(input.agentType, AGENT_TYPE_MAX_CHARS);
  return {
    featureType: 'app',
    featureContext: {
      agentId,
      ...(agentType ? { agentType } : {}),
    },
  };
}

// info 用信封壳包装平台壳：仅拦截 chat/queue 通道，其余通道原样透传
export function createAppEnvelopeShell(
  baseShell: YunaShellApi,
  readContext: () => AppFeatureContextInput,
): YunaShellApi {
  // info 信封壳：保留原壳全部能力，只替换 invoke
  const shell: YunaShellApi = {
    ...baseShell,
    invoke: (channel: string, ...args: unknown[]): Promise<unknown> => {
      // info 非信封通道原样透传（args 位置语义不变）
      if (!ENVELOPE_CHANNELS.has(channel) || !isPlainRecord(args[0])) {
        return baseShell.invoke(channel, ...args);
      }
      const envelope = buildAppFeatureEnvelope(readContext());
      // info 覆盖调用方 domain，并按本轮身份重建 featureContext
      const payload: Record<string, unknown> = {
        ...args[0],
        featureType: envelope.featureType,
      };
      if (envelope.featureContext) {
        payload.featureContext = envelope.featureContext;
      } else {
        delete payload.featureContext;
      }
      return baseShell.invoke(channel, payload, ...args.slice(1));
    },
  };
  return shell;
}
