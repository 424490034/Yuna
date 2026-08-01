// info 编码 CLI 工具预设定义
// info 与 cherry-studio 的 src/shared/data/presets/codeCliTools.ts 对齐
// info 可执行文件名、npm 包和 mise 安装规格的单一事实来源

import { CodeCli } from '../../types/codeCli';

// info 编码 CLI 工具的规范获取信息
export interface CodeCliToolPreset {
  id: CodeCli;
  executable: string;
  packageName: string;
  install: 'registry' | 'npm';
  miseTool: string;
}

type CodeCliToolDefinition = Omit<CodeCliToolPreset, 'miseTool'>;

function defineCodeCliTool(definition: CodeCliToolDefinition): Readonly<CodeCliToolPreset> {
  return Object.freeze({
    ...definition,
    miseTool: definition.install === 'npm' ? `npm:${definition.packageName}` : definition.executable,
  });
}

// info 可执行文件名、npm 包和 mise 安装规格的单一事实来源
export const CODE_CLI_TOOL_PRESETS = Object.freeze([
  defineCodeCliTool({
    id: CodeCli.CLAUDE_CODE,
    executable: 'claude',
    packageName: '@anthropic-ai/claude-code',
    install: 'registry',
  }),
  defineCodeCliTool({
    id: CodeCli.OPENAI_CODEX,
    executable: 'codex',
    packageName: '@openai/codex',
    install: 'registry',
  }),
  defineCodeCliTool({
    id: CodeCli.OPEN_CODE,
    executable: 'opencode',
    packageName: 'opencode-ai',
    install: 'registry',
  }),
  defineCodeCliTool({
    id: CodeCli.OPENCLAW,
    executable: 'openclaw',
    packageName: 'openclaw',
    install: 'npm',
  }),
  defineCodeCliTool({
    id: CodeCli.GEMINI_CLI,
    executable: 'gemini',
    packageName: '@google/gemini-cli',
    install: 'npm',
  }),
  defineCodeCliTool({
    id: CodeCli.QWEN_CODE,
    executable: 'qwen',
    packageName: '@qwen-code/qwen-code',
    install: 'npm',
  }),
  defineCodeCliTool({
    id: CodeCli.KIMI_CODE,
    executable: 'kimi',
    packageName: '@moonshot-ai/kimi-code',
    install: 'npm',
  }),
  defineCodeCliTool({
    id: CodeCli.QODER_CLI,
    executable: 'qoderclicn',
    packageName: '@qodercn-ai/qoderclicn',
    install: 'npm',
  }),
  defineCodeCliTool({
    id: CodeCli.GITHUB_COPILOT_CLI,
    executable: 'copilot',
    packageName: '@github/copilot',
    install: 'npm',
  }),
] as const satisfies readonly Readonly<CodeCliToolPreset>[]);

export const CODE_CLI_TOOL_PRESET_MAP = Object.freeze(
  Object.fromEntries(CODE_CLI_TOOL_PRESETS.map((preset) => [preset.id, preset])) as Record<
    CodeCli,
    Readonly<CodeCliToolPreset>
  >,
);