// info DSH (DeepSeek Harness) 提供商兼容性映射
// info 纯函数模块：将 yuan 的 apiProtocol 协议映射为 dsh 可驱动的 api 协议
// info 渲染层模型过滤与主进程校验共享同一份映射，避免两侧漂移

// info dsh 可驱动的传输协议族（dsh-llm-pi-ai 0.1.0-rc.7）
export type DshApi =
  | 'anthropic-messages'
  | 'google-generative-ai'
  | 'openai-completions'
  | 'openai-responses';

// info 将 apiProtocol 映射为 dsh 协议，无法表达时返回 undefined
export function mapProtocolToDshApi(
  apiProtocol: string | undefined,
): DshApi | undefined {
  switch (apiProtocol) {
    case 'anthropic-messages':
      return 'anthropic-messages';
    case 'openai-responses':
      return 'openai-responses';
    case 'openai-completions':
      return 'openai-completions';
    case 'google-gemini':
      // info Google Generate Content 复用 pi-ai 内建 google 目录路由
      return 'google-generative-ai';
    default:
      return undefined;
  }
}

// info dsh 路由配置要求已知上下文窗口，未知值不可安全驱动
export function hasKnownDshContextWindow(contextWindow: unknown): boolean {
  return (
    typeof contextWindow === 'number' &&
    Number.isFinite(contextWindow) &&
    contextWindow > 0
  );
}

// info DSH rc.7 始终要求文本输入能力
// info yuan 体系中文本输入是隐含默认能力，故恒返回 true；保留签名供后续接入模态目录
export function hasDshTextInput(_supportsVision: boolean | undefined): boolean {
  return true;
}
