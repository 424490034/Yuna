// info 编码 CLI 工具参数可视化表单（按工具分发字段组件）
// info 字段路径与后端 sanitize 白名单一致：直接写入 configBlob，由后端逐键校验注入
import type { ReactNode } from 'react';
import { ClaudeFields } from './ClaudeFields';
import { CodexFields } from './CodexFields';
import { DeepSeekHarnessFields } from './DeepSeekHarnessFields';
import { QwenFields } from './QwenFields';
import { KimiFields } from './KimiFields';
import { OpenCodeFields } from './OpenCodeFields';

// info 工具参数表单接口
export interface ToolFieldsProps {
  // info 当前 CLI 工具
  cliTool: string;
  // info 配置对象（configBlob）
  config: Record<string, unknown>;
  // info 变更回调（直接替换 config 对象）
  onChange: (next: Record<string, unknown>) => void;
}

// info 工具 id → 字段组件映射（缺省工具不渲染）
const FIELDS_BY_TOOL: Record<string, (props: ToolFieldsProps) => ReactNode> = {
  'claude-code': ClaudeFields,
  'openai-codex': CodexFields,
  opencode: OpenCodeFields,
  'qwen-code': QwenFields,
  'kimi-code': KimiFields,
  'deepseek-harness': DeepSeekHarnessFields,
};

// info 编码 CLI 工具参数可视化表单（按工具分发渲染）
export function ToolFields({ cliTool, config, onChange }: ToolFieldsProps) {
  // info 当前工具对应的字段组件
  const Fields = FIELDS_BY_TOOL[cliTool];
  if (!Fields) return null;
  return <Fields cliTool={cliTool} config={config} onChange={onChange} />;
}
