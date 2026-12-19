// info 启动能力解析核心：按 per-provider 能力开关与模型元数据解析启动时生效能力
// info （多模态 / 1M 上下文 / 启动副指令），ACP 写盘、ACP spawn、终端切换等主进程启动路径共用，
// info 保证与渲染侧配置提交（ConfigEditPanel / IDE ConfigEditDialog）逐字同口径

import {
  CLI_MAX_CONTEXT_TOKENS,
  type CliProviderConfig,
} from '../../../../shared/types/codeCli';
import { isSafeLaunchParameters } from '../../../../shared/utils/launchParameters';

// info 模型元数据（与写盘入参 modelMeta 同形状，能力字段均可缺省）
export interface LaunchCapabilityModelMeta {
  // info 模型展示名
  modelLabel?: string;
  // info 模型上下文窗口
  contextWindow?: number;
  // info 模型是否支持推理
  supportsReasoning?: boolean;
  // info 模型是否支持图片输入
  supportsImage?: boolean;
}

// info 解析入参：per-provider 能力开关块 + 模型目录/条目元数据（均可缺省）
export interface LaunchCapabilityInput {
  // info per-provider 配置块（仅取能力三字段，其余字段无关）
  providerConfig?: Pick<
    CliProviderConfig,
    'supportsImage' | 'maxContext' | 'parameters'
  > | null;
  // info 模型目录/条目元数据（写盘透传底稿）
  modelMeta?: LaunchCapabilityModelMeta | null;
}

// info 解析结果：生效模型元数据 + 校验后的启动副指令
export interface LaunchCapability {
  // info 生效模型元数据（开关已按覆盖/兜底语义合并）
  modelMeta: LaunchCapabilityModelMeta;
  // info 启动副指令（trim 后空串表示未配置；不安全直接抛错）
  parameters: string;
}

// info 解析生效启动能力：
// info - 多模态：开关显式值（true/false）优先覆盖，缺省回落目录值，均缺省不注入键
// info - 1M 上下文：开关开启时取目录窗口与 1M 的较大者（不缩短既有窗口），关闭或缺省保留原值
// info - 启动副指令：trim 后过白名单，含不安全字符直接抛错（与启动器同口径拒绝语义）
export function resolveLaunchCapability(
  input: LaunchCapabilityInput,
): LaunchCapability {
  const providerConfig = input.providerConfig ?? undefined;
  const modelMeta = input.modelMeta ?? undefined;
  // info 以入参元数据为底稿，仅在有开关时改写对应字段（保持既有写盘字段形状不回归）
  const effectiveMeta: LaunchCapabilityModelMeta = { ...modelMeta };
  // info 多模态开关：显式值覆盖目录值
  if (providerConfig?.supportsImage !== undefined) {
    effectiveMeta.supportsImage = providerConfig.supportsImage;
  }
  // info 1M 上下文开关：取目录窗口与 1M 的较大者
  if (providerConfig?.maxContext === true) {
    effectiveMeta.contextWindow = Math.max(
      modelMeta?.contextWindow ?? 0,
      CLI_MAX_CONTEXT_TOKENS,
    );
  }
  // info 启动副指令：trim 后空串视为未配置
  const parameters = (providerConfig?.parameters ?? '').trim();
  if (parameters && !isSafeLaunchParameters(parameters)) {
    throw new Error('启动参数包含不安全字符');
  }
  return { modelMeta: effectiveMeta, parameters };
}
