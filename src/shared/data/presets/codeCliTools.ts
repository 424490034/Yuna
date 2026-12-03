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
    // info 技能命名空间由工具 id 派生：卸载侧据此校验归属，避免误删用户自建同名技能
    ...(rest.skillFolderName ? { skillNamespace: `code-cli:${rest.id}` as const } : {}),
  });
}

// info 12 个编码 CLI 工具（不含 OpenClaw，qoder/copilot 为 provider-less 登录型，hermes 为 pipx Python 工具）
export const CODE_CLI_TOOL_PRESETS: readonly CodeCliToolPreset[] = [
  defineCodeCliTool({
    id: CodeCli.CLAUDE_CODE,
    skillFolderName: 'code-mate-claude-code',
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
    // info 读取 claude 配置体系与 ANTHROPIC_* env（与网关注入兼容）
    // info T29 实测：adapter 原生支持 session/load（历史重放），resume 走 load 分支（meta 分支 forkSession 约束不适用）
    acp: {
      kind: 'adapter',
      acpPackageName: '@agentclientprotocol/claude-agent-acp',
      acpVersionPin: '0.89.1',
      acpBinName: 'claude-agent-acp',
      acpArgs: [],
      handshakeTimeoutMs: 150_000,
      resumeKind: 'load',
      idleTtlMs: 600_000,
      supportsStreaming: true,
      supportsYolo: true,
      spawnEnvKeys: ['ANTHROPIC_BASE_URL', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_MODEL'],
    },
    }),
  defineCodeCliTool({
    id: CodeCli.OPENAI_CODEX,
    skillFolderName: 'code-mate-codex',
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
    // info T31 实测（codex-acp 2.2.2 已发布）：adapter 桥接，握手通过、loadSession=true（load 分支）
    // info codex 本体 0.162.1 无原生 ACP flag（app-server 为独立协议）；无 OpenAI 凭证时 -32000 Authentication required（auth_required 分类）
    acp: {
      kind: 'adapter',
      acpPackageName: '@agentclientprotocol/codex-acp',
      acpVersionPin: '2.2.2',
      acpBinName: 'codex-acp',
      acpArgs: [],
      handshakeTimeoutMs: 120_000,
      resumeKind: 'load',
      idleTtlMs: 600_000,
      supportsStreaming: true,
      supportsYolo: true,
      spawnEnvKeys: ['OPENAI_API_KEY'],
    },
  }),
  defineCodeCliTool({
    id: CodeCli.OPEN_CODE,
    skillFolderName: 'code-mate-opencode',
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
      // info session/new 需冷启动全部 MCP servers（含 npx 下载型），实测常超 70s；140s 保证最坏链路（initialize×2 + session/new）仍在前端 startTimeout（3×handshake，上限 480s）内
      handshakeTimeoutMs: 140_000,
      resumeKind: 'load',
      idleTtlMs: 600_000,
      supportsStreaming: true,
      spawnEnvKeys: [],
    },
    }),
  defineCodeCliTool({
    id: CodeCli.ANTIGRAVITY_CLI,
    skillFolderName: 'code-mate-antigravity',
    name: 'Antigravity CLI',
    description: 'Google 官方终端编码代理（Gemini CLI 后继版本）',
    executable: 'agy',
    packageName: 'google-antigravity/antigravity-cli',
    // info 同 opencode：原生二进制经 registry（aqua）安装
    install: 'registry',
    modelProtocol: 'gemini',
    launchKind: 'terminal',
    // info T30 实测（1.1.22）：无 --acp/--experimental-acp 入口（help 无 acp 子命令），暂不接入 ACP
    // info 后续版本若提供 ACP 入口再补 acp 字段（getPresetInternal 会对未接入 CLI 显式报错）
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
    // info T30 实测（0.25.1）：--acp flag 存在、initialize 通过、agentCapabilities.loadSession=true（resumeKind load 确认）
    // info session/new 需 CLI 认证态（OPENAI_API_KEY / qwen 登录），无凭证时主进程收到 -32000 Authentication required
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
    // info ACP 对话接入：kimi 原生 acp 子命令（JSON-RPC over stdio）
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
    id: CodeCli.QODER_CLI,
    skillFolderName: 'code-mate-qoder',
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
    skillFolderName: 'code-mate-github-copilot',
    name: 'GitHub Copilot CLI',
    description: 'GitHub Copilot 终端编码代理',
    executable: 'copilot',
    packageName: '@github/copilot',
    install: 'npm',
    modelProtocol: null,
    launchKind: 'terminal',
    loginHint: '请在该 CLI 内执行 copilot login 登录 GitHub 账号后使用',
    // info ACP 对话接入：copilot 原生 --acp --stdio 入口
    acp: {
      kind: 'native',
      acpVersionPin: '',
      acpArgs: ['--acp', '--stdio'],
      handshakeTimeoutMs: 70_000,
      resumeKind: 'load',
      idleTtlMs: 600_000,
      supportsStreaming: true,
      spawnEnvKeys: [],
    },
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
    // info ACP 对话接入：pi 无原生 ACP，经独立 adapter 包桥接（pi --mode rpc）
    // info adapter 无 fs/terminal 委托，读写与执行均在本地
    acp: {
      kind: 'adapter',
      acpPackageName: 'pi-acp',
      acpVersionPin: '0.0.34',
      acpBinName: 'pi-acp',
      acpArgs: [],
      handshakeTimeoutMs: 120_000,
      resumeKind: 'load',
      idleTtlMs: 600_000,
      supportsStreaming: true,
      spawnEnvKeys: [],
    },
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
    // info ACP 对话接入：hermes 原生 acp 子命令（需已安装 acp extra，日志走 stderr）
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
    id: CodeCli.MINIMAX_CODE,
    skillFolderName: 'code-mate-minimax-code',
    name: 'MiniMax Code',
    description: 'MiniMax 终端编码代理',
    executable: 'mcode',
    packageName: '@minimax-ai/code',
    install: 'npm',
    modelProtocol: 'chat',
    launchKind: 'terminal',
    // info 可选依赖 better-sqlite3 需源码编译；该包自身 postinstall 校验原生安装
    npmAllowBuilds: ['@minimax-ai/code', 'better-sqlite3'],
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

// info ACP 首批开放 CLI（其余 preset 保留数据但不对外暴露，后续按批放开）
export const ACP_FIRST_BATCH_CLI_IDS = [
  CodeCli.CLAUDE_CODE,
  CodeCli.OPEN_CODE,
] as const;

// info 判断 CLI 是否属于 ACP 首批开放范围
export function isAcpFirstBatchCli(cliId: string): boolean {
  return (ACP_FIRST_BATCH_CLI_IDS as readonly string[]).includes(cliId);
}

// info 按工具 id 索引的 preset 映射（OpenClaw 无 preset，走网关快捷卡片链路，故为 Partial）
// info 采用无原型对象：Object.fromEntries 产出的对象继承 Object.prototype，
// info 自定义工具名（constructor/toString 等继承属性名）会被误判为内置预设
export const CODE_CLI_TOOL_PRESET_MAP: Partial<Record<CodeCli, CodeCliToolPreset>> = Object.freeze(
  Object.assign(
    Object.create(null) as Partial<Record<CodeCli, CodeCliToolPreset>>,
    Object.fromEntries(CODE_CLI_TOOL_PRESETS.map((preset) => [preset.id, preset])),
  ) as Partial<Record<CodeCli, CodeCliToolPreset>>,
);
