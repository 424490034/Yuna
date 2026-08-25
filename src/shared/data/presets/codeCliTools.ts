// info 编码 CLI 工具预设定义
// info 与 cherry-studio 的 src/shared/data/presets/codeCliTools.ts 对齐
// info 可执行文件名、npm 包和模型协议的单一事实来源

import { CodeCli, CodeCliToolPreset } from '../../types/codeCli';

// info 除派生字段 miseTool 外的工具定义（install 为必填，miseTool 由推导填充）
type CodeCliToolDefinition = Omit<CodeCliToolPreset, 'miseTool'>;

// info 推导 mise 安装 recipe：npm 后端为 npm:<pkg>，registry 后端为可执行名（对齐原版 defineCodeCliTool）
function defineCodeCliTool(definition: CodeCliToolDefinition): Readonly<CodeCliToolPreset> {
  return Object.freeze({
    ...definition,
    miseTool: definition.install === 'npm' ? `npm:${definition.packageName}` : definition.executable,
  });
}

// info 9 个编码 CLI 工具（不含 OpenClaw，qoder/copilot 为 provider-less 登录型）
export const CODE_CLI_TOOL_PRESETS: readonly CodeCliToolPreset[] = [
  defineCodeCliTool({
    id: CodeCli.CLAUDE_CODE,
    name: 'Claude Code',
    description: 'Anthropic 官方终端编码代理',
    executable: 'claude',
    packageName: '@anthropic-ai/claude-code',
    // info aqua 的 claude 定义指向 storage.googleapis.com（GCS）直连极慢（150KB/s）且镜像无法覆盖，
    // info 改走 npm 后端装 wrapper + npmNativeBinary 补装平台原生二进制（npmmirror 13MB/s 快源）
    install: 'npm',
    modelProtocol: 'anthropic-messages',
    launchKind: 'terminal',
    npmNativeBinary: true,
  }),
  defineCodeCliTool({
    id: CodeCli.OPENAI_CODEX,
    name: 'OpenAI Codex',
    description: 'OpenAI 官方终端编码代理',
    executable: 'codex',
    packageName: '@openai/codex',
    // info 同 claude：registry（aqua）后端下载 100MB 原生二进制经 GitHub 镜像（ghfast.top）
    // info 回源极慢且易卡死，改走 npm 后端装 wrapper + npmNativeBinary 补装平台二进制（npmmirror 快源）
    install: 'npm',
    modelProtocol: 'openai-responses',
    launchKind: 'terminal',
    npmNativeBinary: true,
  }),
  defineCodeCliTool({
    id: CodeCli.OPEN_CODE,
    name: 'OpenCode',
    description: '开源终端编码代理',
    executable: 'opencode',
    packageName: 'opencode-ai',
    // info 同 claude：原生二进制经 registry（aqua）安装
    install: 'registry',
    modelProtocol: 'chat',
    launchKind: 'terminal',
  }),
  defineCodeCliTool({
    id: CodeCli.GEMINI_CLI,
    name: 'Gemini CLI',
    description: 'Google 官方终端编码代理',
    executable: 'gemini',
    packageName: '@google/gemini-cli',
    install: 'npm',
    modelProtocol: 'gemini',
    launchKind: 'terminal',
  }),
  defineCodeCliTool({
    id: CodeCli.QWEN_CODE,
    name: 'Qwen Code',
    description: '通义千问终端编码代理',
    executable: 'qwen',
    packageName: '@qwen-code/qwen-code',
    install: 'npm',
    modelProtocol: 'chat',
    launchKind: 'terminal',
  }),
  defineCodeCliTool({
    id: CodeCli.KIMI_CODE,
    name: 'Kimi Code',
    description: 'Kimi 终端编码代理',
    executable: 'kimi',
    packageName: '@moonshot-ai/kimi-code',
    install: 'npm',
    modelProtocol: 'chat',
    launchKind: 'terminal',
  }),
  defineCodeCliTool({
    id: CodeCli.QODER_CLI,
    name: 'Qoder CLI',
    description: 'Qoder 终端编码代理',
    executable: 'qoderclicn',
    packageName: '@qodercn-ai/qoderclicn',
    install: 'npm',
    modelProtocol: null,
    launchKind: 'terminal',
    loginHint: '请在该 CLI 内手动登录 Qoder 账号后使用',
  }),
  defineCodeCliTool({
    id: CodeCli.GITHUB_COPILOT_CLI,
    name: 'GitHub Copilot CLI',
    description: 'GitHub Copilot 终端编码代理',
    executable: 'copilot',
    packageName: '@github/copilot',
    install: 'npm',
    modelProtocol: null,
    launchKind: 'terminal',
    loginHint: '请在该 CLI 内执行 copilot login 登录 GitHub 账号后使用',
  }),
  defineCodeCliTool({
    id: CodeCli.PI,
    name: 'Pi',
    description: '开源终端编码代理',
    executable: 'pi',
    packageName: '@earendil-works/pi-coding-agent',
    install: 'npm',
    modelProtocol: 'chat',
    launchKind: 'terminal',
  }),
  defineCodeCliTool({
    id: CodeCli.DEEPSEEK_HARNESS,
    name: 'DeepSeek Harness',
    description: 'DeepSeek 官方 Web 托管编码代理（DSH）',
    executable: 'dsh',
    packageName: '@deepseek-ai/dsh',
    install: 'npm',
    modelProtocol: 'chat',
    // info Web 托管型：启动 dsh web 服务打开网页操作，无项目目录终端启动语义
    launchKind: 'web',
    // info DSH 当前走预发布版本安装
    misePrerelease: true,
    // info DSH npm 包需 shell-out 方式包装为可执行文件
    miseNpmShellOut: true,
  }),
];

// info 按工具 id 索引的 preset 映射（OpenClaw 无 preset，走网关快捷卡片链路，故为 Partial）
export const CODE_CLI_TOOL_PRESET_MAP: Partial<Record<CodeCli, CodeCliToolPreset>> = Object.freeze(
  Object.fromEntries(CODE_CLI_TOOL_PRESETS.map((preset) => [preset.id, preset])) as Partial<
    Record<CodeCli, CodeCliToolPreset>
  >,
);
