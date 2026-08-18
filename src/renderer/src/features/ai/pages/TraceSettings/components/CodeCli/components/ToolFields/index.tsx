// info 编码 CLI 工具参数可视化表单（按工具分发字段组件，basic 区）
// info 字段路径与后端 sanitize 白名单一致：直接写入 configBlob，由后端逐键校验注入

import type { CodeCliId } from '../../../../../../../../../../shared/types/codeCli';
import { ClaudeFields } from './ClaudeFields';
import { CodexFields } from './CodexFields';
import { DeepSeekHarnessFields } from './DeepSeekHarnessFields';
import { GeminiFields } from './GeminiFields';
import { QwenFields } from './QwenFields';
import { KimiFields } from './KimiFields';
import { OpenCodeFields } from './OpenCodeFields';

// info 工具参数表单接口
export interface ToolFieldsProps {
  // info 当前 CLI 工具
  cliTool: CodeCliId;
  // info 配置对象（configBlob）
  config: Record<string, unknown>;
  // info 变更回调（直接替换 config 对象）
  onChange: (next: Record<string, unknown>) => void;
}

/** 编码 CLI 工具参数可视化表单 */
export function ToolFields({ cliTool, config, onChange }: ToolFieldsProps) {
  // info 按工具分发渲染
  switch (cliTool) {
    case 'claude-code':
      return <ClaudeFields config={config} onChange={onChange} />;
    case 'openai-codex':
      return <CodexFields config={config} onChange={onChange} />;
    case 'opencode':
      return <OpenCodeFields config={config} onChange={onChange} />;
    case 'gemini-cli':
      return <GeminiFields config={config} onChange={onChange} />;
    case 'qwen-code':
      return <QwenFields config={config} onChange={onChange} />;
    case 'kimi-code':
      return <KimiFields config={config} onChange={onChange} />;
    case 'deepseek-harness':
      return <DeepSeekHarnessFields config={config} onChange={onChange} />;
    default:
      return null;
  }
}
