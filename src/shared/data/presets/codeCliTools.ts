// info 编码 CLI 工具预设定义
// info 与 cherry-studio 的 src/shared/data/presets/codeCliTools.ts 对齐
// info 可执行文件名、npm 包和模型协议的单一事实来源

import { CodeCli, CodeCliToolPreset } from '../../types/codeCli';

// info 9 个编码 CLI 工具（不含 OpenClaw，qoder/copilot 为 provider-less 登录型）
export const CODE_CLI_TOOL_PRESETS: readonly CodeCliToolPreset[] = [
  {
    id: CodeCli.CLAUDE_CODE,
    name: 'Claude Code',
    description: 'Anthropic 官方终端编码代理',
    executable: 'claude',
    packageName: '@anthropic-ai/claude-code',
    modelProtocol: 'anthropic-messages',
  },
  {
    id: CodeCli.OPENAI_CODEX,
    name: 'OpenAI Codex',
    description: 'OpenAI 官方终端编码代理',
    executable: 'codex',
    packageName: '@openai/codex',
    modelProtocol: 'openai-responses',
  },
  {
    id: CodeCli.OPEN_CODE,
    name: 'OpenCode',
    description: '开源终端编码代理',
    executable: 'opencode',
    packageName: 'opencode-ai',
    modelProtocol: 'chat',
  },
  {
    id: CodeCli.GEMINI_CLI,
    name: 'Gemini CLI',
    description: 'Google 官方终端编码代理',
    executable: 'gemini',
    packageName: '@google/gemini-cli',
    modelProtocol: 'gemini',
  },
  {
    id: CodeCli.QWEN_CODE,
    name: 'Qwen Code',
    description: '通义千问终端编码代理',
    executable: 'qwen',
    packageName: '@qwen-code/qwen-code',
    modelProtocol: 'chat',
  },
  {
    id: CodeCli.KIMI_CODE,
    name: 'Kimi Code',
    description: 'Kimi 终端编码代理',
    executable: 'kimi',
    packageName: '@moonshot-ai/kimi-code',
    modelProtocol: 'chat',
  },
  {
    id: CodeCli.QODER_CLI,
    name: 'Qoder CLI',
    description: 'Qoder 终端编码代理',
    executable: 'qoderclicn',
    packageName: '@qodercn-ai/qoderclicn',
    modelProtocol: null,
    loginHint: '请在该 CLI 内手动登录 Qoder 账号后使用',
  },
  {
    id: CodeCli.GITHUB_COPILOT_CLI,
    name: 'GitHub Copilot CLI',
    description: 'GitHub Copilot 终端编码代理',
    executable: 'copilot',
    packageName: '@github/copilot',
    modelProtocol: null,
    loginHint: '请在该 CLI 内执行 copilot login 登录 GitHub 账号后使用',
  },
  {
    id: CodeCli.PI,
    name: 'Pi',
    description: '开源终端编码代理',
    executable: 'pi',
    packageName: '@earendil-works/pi-coding-agent',
    modelProtocol: 'chat',
  },
  {
    id: CodeCli.DEEPSEEK_HARNESS,
    name: 'DeepSeek Harness',
    description: 'DeepSeek 官方 Web 托管编码代理（DSH）',
    executable: 'dsh',
    packageName: '@deepseek-ai/dsh',
    modelProtocol: 'chat',
    // info DSH 当前走预发布版本安装
    misePrerelease: true,
    // info DSH npm 包需 shell-out 方式包装为可执行文件
    miseNpmShellOut: true,
  },
];

// info 按工具 id 索引的 preset 映射（OpenClaw 无 preset，走网关快捷卡片链路，故为 Partial）
export const CODE_CLI_TOOL_PRESET_MAP: Partial<Record<CodeCli, CodeCliToolPreset>> = Object.freeze(
  Object.fromEntries(CODE_CLI_TOOL_PRESETS.map((preset) => [preset.id, preset])) as Partial<
    Record<CodeCli, CodeCliToolPreset>
  >,
);
