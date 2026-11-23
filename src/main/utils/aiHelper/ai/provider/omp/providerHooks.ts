// info Provider 钩子：按 provider id 安装流式/图像适配器，未安装时沿用内置实现

// info 流式钩子入参（保持与内置适配器等价的模型/上下文/选项）
export interface OmpProviderStreamHookInput {
  // info 已准备模型
  model: unknown;
  // info 会话上下文
  context: unknown;
  // info 流式选项
  options: unknown;
}

// info 图像钩子入参
export interface OmpProviderImageHookInput {
  // info 已准备模型
  model: unknown;
  // info 图像生成请求
  request: unknown;
  // info 图像生成选项
  options: unknown;
}

// info 流式钩子
export type OmpProviderStreamHook = (
  input: OmpProviderStreamHookInput,
) => unknown;

// info 图像钩子
export type OmpProviderImageHook = (
  input: OmpProviderImageHookInput,
) => Promise<unknown>;

// info Provider 钩子集合（缺省成员沿用内置实现）
export interface OmpProviderHooks {
  // info 流式适配器
  stream?: OmpProviderStreamHook;
  // info 图像生成适配器
  generateImage?: OmpProviderImageHook;
}

// info 已安装钩子（provider id → hooks）
const installedHooks = new Map<string, OmpProviderHooks>();

// info 安装 Provider 钩子；传 undefined 或空钩子恢复内置实现
export function setOmpProviderHooks(
  provider: string,
  hooks: OmpProviderHooks | undefined,
): void {
  const key = provider.trim();
  if (!key) {
    return;
  }
  if (hooks?.stream || hooks?.generateImage) {
    installedHooks.set(key, hooks);
    return;
  }
  installedHooks.delete(key);
}

// info 读取 Provider 钩子（无则 undefined）
export function getOmpProviderHooks(
  provider: string,
): OmpProviderHooks | undefined {
  return installedHooks.get(provider.trim());
}

// info 测试钩子：清空已安装钩子
export function resetOmpProviderHooksForTesting(): void {
  installedHooks.clear();
}
