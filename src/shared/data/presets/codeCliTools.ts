// info 编码 CLI 工具预设定义
// info 可执行文件名、npm 包和模型协议的单一事实来源

import { CodeCli, CodeCliToolPreset } from '../../types/codeCli';
import type { CodeCliToolDefinition } from '../../types/codeCli';

// info 推导 mise 安装 recipe：npm 后端为 npm:<pkg>，registry 后端为可执行名，
// info pipx 后端为 pipx:<pkg>[extras=a,b]（extras 由 pipxExtras 提供，与 defineCodeCliTool 推导逻辑保持一致）
// info ACP 接入预设存在时，adapter 型额外推导 acpMiseTool = npm:<acpPackageName>@<精确版本 pin>
function defineCodeCliTool(definition: CodeCliToolDefinition): Readonly<CodeCliToolPreset> {
  const { pipxExtras, acp, ...rest } = definition;
  const packageTool =
    rest.install === 'registry' ? rest.executable : `${rest.install}:${rest.packageName}`;
  const extras =
    rest.install === 'pipx' && pipxExtras?.length ? pipxExtras.join(',') : '';
  const acpMiseTool =
    acp?.kind === 'adapter' && acp.acpPackageName
      ? `npm:${acp.acpPackageName}@${acp.acpVersionPin}`
      : undefined;
  return Object.freeze({
    ...rest,
    miseTool: extras ? `${packageTool}[extras=${extras}]` : packageTool,
    ...(acp ? { acp: acpMiseTool ? { ...acp, acpMiseTool } : acp } : {}),
  });
}

// info 11 个编码 CLI 工具（不含 OpenClaw，qoder/copilot 为 provider-less 登录型，hermes 为 pipx Python 工具）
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
    // info ACP 对话接入：claude CLI 无原生 ACP，经独立 adapter 包（Claude Agent SDK 驱动）桥接
    // info 读取 claude 配置体系与 ANTHROPIC_* env（与网关注入兼容）；resume 走 claudeCode meta 分支
    acp: {
      kind: 'adapter',
      acpPackageName: '@agentclientprotocol/claude-agent-acp',
      acpVersionPin: '0.89.1',
      acpBinName: 'claude-agent-acp',
      acpArgs: [],
      handshakeTimeoutMs: 150_000,
      resumeKind: 'meta',
      idleTtlMs: 600_000,
      supportsStreaming: true,
      supportsYolo: true,
      spawnEnvKeys: ['ANTHROPIC_BASE_URL', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_MODEL'],
    },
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
    // info ACP 对话接入：opencode 官方 acp 子命令（JSON-RPC over stdio）
    acp: {
      kind: 'native',
      acpVersionPin: '',
      acpArgs: ['acp'],
      handshakeTimeoutMs: 70_000,
      resumeKind: 'load',
      idleTtlMs: 600_000,
      supportsStreaming: true,
      spawnEnvKeys: [],
    },
    }),
  defineCodeCliTool({
    id: CodeCli.ANTIGRAVITY_CLI,
    name: 'Antigravity CLI',
    description: 'Google 官方终端编码代理（Gemini CLI 后继版本）',
    executable: 'agy',
    packageName: 'google-antigravity/antigravity-cli',
    // info 同 opencode：原生二进制经 registry（aqua）安装
    install: 'registry',
    modelProtocol: 'gemini',
    launchKind: 'terminal',
    // info ACP 对话接入：gemini 系原生 ACP；旧版本 flag 为 --experimental-acp，启动时探测回退
    acp: {
      kind: 'native',
      acpVersionPin: '',
      acpArgs: ['--acp'],
      handshakeTimeoutMs: 70_000,
      resumeKind: 'load',
      idleTtlMs: 600_000,
      supportsStreaming: true,
      spawnEnvKeys: [],
    },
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
    // info ACP 对话接入：qwen 为 gemini fork，原生 ACP 与 gemini 同一协议路径
    acp: {
      kind: 'native',
      acpVersionPin: '',
      acpArgs: ['--acp'],
      handshakeTimeoutMs: 70_000,
      resumeKind: 'load',
      idleTtlMs: 600_000,
      supportsStreaming: true,
      supportsYolo: true,
      spawnEnvKeys: ['OPENAI_BASE_URL', 'OPENAI_API_KEY', 'OPENAI_MODEL'],
    },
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
    id: CodeCli.HERMES,
    name: 'Hermes',
    description: 'Python 终端编码代理（内置 Web Dashboard）',
    executable: 'hermes',
    packageName: 'hermes-agent',
    install: 'pipx',
    modelProtocol: 'chat',
    // info Hermes 支持 terminal 启动 + Web Dashboard 托管双形态，launchKind 取 terminal，
    // info Dashboard 由独立的 hermes_dashboard 链路启动（pipx extras=web 提供 web 能力）
    launchKind: 'terminal',
    pipxExtras: ['web'],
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
    // info DSH npm 包需 shell-out 方式包装为可执行文件（mise 解析 DSH 递归 peer 图超定点上限）
    miseNpmShellOut: true,
    // info dsh-scope 仅是传递性 peer，npm 平铺安装可能报成功但实际漏装；安装/升级复验按运行时解析链校验兜底
    requiredPeer: { host: '@deepseek-ai/dsh-agent-loop', peer: '@deepseek-ai/dsh-scope' },
  }),
];

// info 按工具 id 索引的 preset 映射（OpenClaw 无 preset，走网关快捷卡片链路，故为 Partial）
export const CODE_CLI_TOOL_PRESET_MAP: Partial<Record<CodeCli, CodeCliToolPreset>> = Object.freeze(
  Object.fromEntries(CODE_CLI_TOOL_PRESETS.map((preset) => [preset.id, preset])) as Partial<
    Record<CodeCli, CodeCliToolPreset>
  >,
);
