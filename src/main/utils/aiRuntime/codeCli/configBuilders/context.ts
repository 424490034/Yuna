// info 配置生成 builders 共享上下文：构建上下文类型 + 磁盘配置可解析校验

import {
  CLI_CONFIG_FILE_SPECS,
  type CliConfigTarget,
  type CliConfigWriteFile,
  type CodeCliToolPreset,
} from '../../../../../shared/types/codeCli';
import { parseTomlOrNull, parseJsonOrNull, parseYamlOrNull } from '../configRender';

export type { CliConfigWriteFile };

// info 构建上下文：preset + 语义 providerName + 已解析凭证 + 原始 configBlob
export interface BuildConfigContext {
  preset: CodeCliToolPreset;
  providerName: string;
  resolved: {
    apiKey: string;
    baseUrl: string;
    model: string;
    // info 模型展示名（缺省回退 model id，Qwen/Pi/OpenCode 写入 name/modelLabel）
    modelLabel?: string;
    // info 模型上下文窗口（Kimi max_context_size / OpenCode/Pi contextWindow）
    contextWindow?: number;
    // info 模型是否支持推理（OpenCode/Pi reasoning 标记）
    supportsReasoning?: boolean;
    // info 模型是否支持图像输入（Pi input 数组写 ['text','image']）
    supportsImage?: boolean;
    // info 供应商自定义请求头（OpenCode 供应商 options.headers 数据源，网关转发时可选注入）
    headers?: Record<string, string | string[] | undefined>;
    // info 供应商配置的备用模型列表（OpenCode/Pi 多模型展开写入；裸模型 id 已去前缀去重且不含主模型）
    fallbackModels?: string[];
  };
  // info 供应商协议：OpenCode npm 包 / Pi api 类型按此推导（缺省按 openai-completions 处理）
  apiProtocol?:
    | 'openai-completions'
    | 'openai-responses'
    | 'anthropic-messages'
    | 'google-gemini';
  configBlob?: Record<string, unknown>;
  // info 平台 MCP 目录注入产物（异步 handler 读取 store 后注入；map=对象映射方言、list=数组方言，builder 内与用户配置合并，用户优先）
  platformMcp?: {
    map?: Record<string, unknown>;
    list?: unknown[];
  };
  // info 网关模式：真实 key 不落盘，gemini 需强制 v1beta
  gateway?: boolean;
}

// info 现有磁盘文件内容（target -> 文本）
export type ExistingContent = Partial<Record<CliConfigTarget, string>>;

/**
 * 校验磁盘已有配置均可解析：全部可解析返回 null，否则返回错误提示。
 * 写回前调用，防止磁盘文件语法错误时静默解析为空对象、覆盖清空用户原有配置。
 * dotenv 目标无结构语法，跳过校验。
 */
export function validateExistingConfigsParseable(
  existing: ExistingContent,
): string | null {
  const entries = Object.entries(existing ?? {}) as [CliConfigTarget, string][];
  for (const [target, text] of entries) {
    if (!text || !text.trim()) continue;
    const spec = CLI_CONFIG_FILE_SPECS[target];
    if (!spec || spec.language === 'dotenv') continue;
    const parsed =
      spec.language === 'toml'
        ? parseTomlOrNull(text)
        : spec.language === 'yaml'
          ? parseYamlOrNull(text)
          : parseJsonOrNull(text);
    if (parsed === null) {
      return `配置文件 ${spec.label} 语法错误，已中止写入，请先在 Raw 编辑器中修复后重试`;
    }
  }
  return null;
}
