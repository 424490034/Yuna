// info 生成单连接的 dsh cordis.yml composition 字符串
// info composition 以类型化条目列表组装、用 yaml 库序列化 — 缩进与引号由序列化器负责
// info 全部内联为具体值；仅有的环境变量间接引用为 apiKeyEnv: YUAN_DSH_API_KEY
// info （密钥不入文件）与 bridge socket（插件自行从 YUAN_DSH_BRIDGE_SOCK 读取）
// info 所有插件 name 在生成时解析为预打包运行时产物的绝对 file URL：
// info 打包后应用从外部配置目录运行 composition，裸包名无法解析
// info 0.1.2 起 agent-spine-demo 已停发 — spine 拆分为显式插件条目组合

import path from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  type BridgePermissionMode,
  type DshRuntimeEntrySpecifier,
  resolveBundledDshRuntimeEntry,
} from '@yuan-platform/dsh-bridge';
import { stringify } from 'yaml';

import type { DshApi } from '../../../../../shared/ai/dshModelCompatibility';
import type { DshModelConfig } from './modelInjection';

// info 判断当前是否 Windows 平台
function isWindowsPlatform(): boolean {
  return process.platform === 'win32';
}

// info 将 asar 包内路径转换为 asar.unpacked 磁盘路径（开发模式原样返回）
function toAsarUnpackedPath(filePath: string): string {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { app: electronApp } = require('electron');
    if (!electronApp || !electronApp.isPackaged) return filePath;
    const appPath = electronApp.getAppPath();
    if (!appPath.endsWith('.asar')) return filePath;
    const unpackedAppPath = appPath.replace(/\.asar$/, '.asar.unpacked');
    if (filePath === appPath) return unpackedAppPath;
    const sep = path.sep;
    const appPathPrefix = `${appPath}${sep}`;
    if (!filePath.startsWith(appPathPrefix)) return filePath;
    return path.join(unpackedAppPath, path.relative(appPath, filePath));
  } catch {
    // info 非 Electron 环境或路径解析失败时原样返回
    return filePath;
  }
}

// info 解析 composition 插件标识符到预打包运行时产物的磁盘入口路径
export function resolveDshPluginPath(specifier: DshRuntimeEntrySpecifier): string {
  return toAsarUnpackedPath(resolveBundledDshRuntimeEntry(specifier));
}

// info 将插件入口路径转换为 Node ESM 加载器要求的 URL 形式
export function toDshPluginUrl(pluginPath: string, windows = isWindowsPlatform()): string {
  return pathToFileURL(pluginPath, { windows }).href;
}

// info 解析由运行时执行器（Bun 或 Electron-as-Node）拉起的 dsh 运行时 bin（自建 boot entry）
export function resolveDshRuntimeBinPath(): string {
  return resolveDshPluginPath('@yuan-platform/dsh-bridge/bin');
}

// info composition 输入参数
export interface DshCompositionInput {
  // info provider 路由键（providers 字典键）
  providerName: string;
  // info 传输协议族
  api: DshApi;
  // info 端点 URL
  baseUrl: string;
  // info 附加请求头
  headers?: Record<string, string>;
  // info 连接冻结的推理级别（缺省保持 Provider 默认）
  reasoning?: string;
  // info 路由的单个模型条目
  modelConfig: DshModelConfig;
  // info 工作区路径
  workspacePath: string;
  // info yuan 管理的 DSH home（持久附件存储）
  dshRoot: string;
  // info JSONL 会话持久化根目录
  sessionsRoot: string;
  // info 权限模式
  permissionMode: BridgePermissionMode;
  // info yuan 物化的系统提示词；空串保持 spine 原生人格
  persona: string;
  // info 工作区 system.md 已替换原生基底 — 丢弃 dsh 身份句
  customBase: boolean;
  // info Agent 启用的 yuan 受管技能目录（composition customSkillDirs）
  skillDirs: readonly string[];
  // info 可选官方插件追加条目（经 DshRuntimeEntrySpecifier 白名单校验；与基础条目 id 冲突时跳过）
  // info specifier 与 fileUrl 二选一：官方插件走预打包 specifier，用户插件走磁盘产物 file URL
  extraPlugins?: ReadonlyArray<{ id: string; specifier?: DshRuntimeEntrySpecifier; fileUrl?: string; config?: Record<string, unknown> }>;
  // info 平台覆盖（composition 契约测试用）
  platform?: NodeJS.Platform;
}

// info 单条 cordis.yml 行：已解析的插件入口 + 可选配置块
interface DshCompositionEntry {
  // info 条目 ID
  id: string;
  // info 插件入口（file URL）
  name: string;
  // info 可选配置块
  config?: Record<string, unknown>;
}

// info dsh 基础包的 plan:policy 段落（去掉 ask_user_question 指引；plan 审阅仅走 exit_plan_mode）
const DSH_PLAN_MODE_SECTION = [
  "You are in plan mode. Stay in plan mode until exit_plan_mode succeeds or the user switches the session mode. Imperative language to implement changes means plan the implementation, not execute it. A user's conversational agreement — including an answer confirming something you asked — approves nothing and does not end plan mode; fold the confirmed decision into the plan and submit it through exit_plan_mode.",
  'Explore first. Use non-mutating reads, searches, static analysis, and checks to ground the plan in the actual repository. Do not edit or write files, change configuration, run formatters or code generation that rewrites tracked files, commit, or otherwise carry out the plan. Prefer existing functions and patterns over new machinery.',
  'The tool catalog stays the same across modes for request-cache stability. These plan-mode rules override any later tool description or guidance that suggests using mutation tools; those tools remain listed only to keep the request shape stable. Do not use todo_write to track this planning phase: it tracks implementation after an approved plan, while the plan itself belongs to exit_plan_mode.',
  'Make the plan decision-complete: state the goal and success criteria; group implementation changes by subsystem; identify public API, schema, and data-flow changes; cover edge cases, failure modes, tests, acceptance criteria, and explicit assumptions. Keep it concise enough to review but detailed enough that another engineer can implement it without making design decisions.',
  'When ready, call exit_plan_mode with the complete plan markdown, starting with a # title. Make exit_plan_mode the only and final tool call in that assistant response: it presents the plan for approval, and implementation begins only in a later step after approval. Do not paste the final plan as a plain reply or ask "should I proceed?" in prose. If review rejects it, incorporate the feedback and present again. If the review channel is unavailable or aborted, stay in plan mode and ask the user to switch modes manually; do not proceed with implementation.',
].join('\n\n');

// info 构建 provider 路由配置块
function buildProviderRoute(input: DshCompositionInput): Record<string, unknown> {
  return {
    apiKeyEnv: 'YUAN_DSH_API_KEY',
    // info Google 为目录 Provider 复用：显式声明其协议会被 dsh 拒绝
    ...(input.api === 'google-generative-ai' ? {} : { api: input.api }),
    baseURL: input.baseUrl,
    ...(input.headers && Object.keys(input.headers).length ? { headers: input.headers } : {}),
    ...(input.reasoning ? { reasoning: input.reasoning } : {}),
    models: [
      {
        id: input.modelConfig.id,
        ...(input.modelConfig.name ? { name: input.modelConfig.name } : {}),
        contextWindow: input.modelConfig.contextWindow,
        maxTokens: input.modelConfig.maxTokens,
        input: [...input.modelConfig.input],
      },
    ],
  };
}

// info 构建 system-prompt 配置块（人格基底与身份句开关）
function buildSystemPromptConfig(input: DshCompositionInput): Record<string, unknown> {
  return {
    // info dsh 在渲染时严格插值 {{var}}（未知引用会抛错）；yuan 文本不使用 dsh 变量，
    // info 破坏所有开括号避免回合崩溃
    ...(input.persona ? { persona: input.persona.replaceAll('{{', '{ {') } : {}),
    // info 工作区 system.md 替换人格基底时仅丢弃 dsh 身份句 — 工具指引段保留
    ...(input.customBase ? { includeHarnessIdentity: false } : {}),
  };
}

// info 构建 dsh composition YAML 字符串
export function buildDshCompositionYaml(input: DshCompositionInput): string {
  const isWindows = input.platform === undefined ? isWindowsPlatform() : input.platform === 'win32';
  // info 条目工厂：解析预打包产物路径并转 URL
  const entry = (id: string, specifier: DshRuntimeEntrySpecifier, config?: Record<string, unknown>): DshCompositionEntry => ({
    id,
    name: toDshPluginUrl(resolveDshPluginPath(specifier), isWindows),
    ...(config ? { config } : {}),
  });

  const entries: DshCompositionEntry[] = [
    entry('sdk-jsonrpc-server', '@deepseek-ai/dsh-sdk-jsonrpc-server', { maxTokensAsSuccess: false }),
    entry('llm-pi-ai', '@deepseek-ai/dsh-llm-pi-ai', { providers: { [input.providerName]: buildProviderRoute(input) } }),
    // info 无配置 = 普通模式：空/限流/服务端/超时/传输错误重试 2 次，500ms→10s 退避
    entry('llm-retry', '@deepseek-ai/dsh-llm-retry'),
    entry('sandbox', '@deepseek-ai/dsh-sandbox-local'),
    entry('sandbox-policy', '@deepseek-ai/dsh-sandbox-policy', {
      mode: input.permissionMode === 'bypassPermissions' ? 'danger-full-access' : 'workspace-write',
      workspaceRoot: input.workspacePath,
    }),
    entry('subprocess', '@deepseek-ai/dsh-subprocess-local'),
    entry('shell-executor', isWindows ? '@deepseek-ai/dsh-pwsh-sandbox' : '@deepseek-ai/dsh-bash-sandbox', {
      cwd: input.workspacePath,
    }),
    // info policy 恒为 ask — bypass 由 bridge 插件的 allow-all 表达，绝不使用 never
    entry('approval', '@deepseek-ai/dsh-user-approval', { policy: 'ask' }),
    // info 以下为 0.1.2 拆分后的 agent spine 显式条目（替代已停发的 agent-spine-demo）
    entry('timer', '@deepseek-ai/cordis-plugin-timer'),
    entry('llm', '@deepseek-ai/dsh-llm'),
    entry('session', '@deepseek-ai/dsh-session'),
    entry('session-title', '@deepseek-ai/dsh-session-title', {
      fallbackMaxWords: 5,
      fallbackMaxBytes: 40,
      maxTitleBytes: 80,
    }),
    entry('system-prompt', '@deepseek-ai/dsh-system-prompt', buildSystemPromptConfig(input)),
    entry('tools', '@deepseek-ai/dsh-tools'),
    entry('agent', '@deepseek-ai/dsh-agent'),
    entry('invariants', '@deepseek-ai/dsh-invariants'),
    entry('session-invariant', '@deepseek-ai/dsh-session/invariant'),
    entry('agent-invariant', '@deepseek-ai/dsh-agent/invariant'),
    entry('scope-invariant', '@deepseek-ai/dsh-scope/invariant'),
    entry('agent-loop-invariant', '@deepseek-ai/dsh-agent-loop/invariant'),
    entry('agent-loop', '@deepseek-ai/dsh-agent-loop', { agents: [] }),
    // info AGENTS.md/CLAUDE.md 为受信工作区文本
    entry('workspace-context', '@deepseek-ai/dsh-agent-instructions', { dshHome: input.dshRoot, maxBytes: 32768 }),
    // info 技能目录：yuan 拥有根列表（fail-closed 发现），成员变化经签名触发重建
    ...(input.skillDirs.length
      ? [
          entry('skill', '@deepseek-ai/dsh-skill'),
          entry('skill-filesystem', '@deepseek-ai/dsh-skill-filesystem', {
            dshHome: input.dshRoot,
            includeDefaultRoots: false,
            customSkillDirs: [...input.skillDirs],
            watch: false,
          }),
          entry('tool-skill', '@deepseek-ai/dsh-tool-skill'),
        ]
      : []),
    entry('shell-env', '@deepseek-ai/dsh-shell-env', { dshHome: input.dshRoot }),
    // info 每平台恰好一个 shell 工具；无后台运行
    entry(
      isWindows ? 'tool-pwsh' : 'tool-bash',
      isWindows ? '@deepseek-ai/dsh-tool-pwsh' : '@deepseek-ai/dsh-tool-bash',
      { enableRunInBackground: false },
    ),
    entry('fs', '@deepseek-ai/dsh-fs-local', { cwd: input.workspacePath }),
    entry('attachments', '@deepseek-ai/dsh-attachment-local', { dshHome: input.dshRoot }),
    entry('tool-fs', '@deepseek-ai/dsh-tool-fs'),
    // info 无后台 bash 与 jobs 平面；后台工作仅为可延续子代理
    entry('tool-todo', '@deepseek-ai/dsh-tool-todo', { allowParallelInProgress: false }),
    // info token-meter 拒绝任何配置键；contextBreakdown 单位由 session-projection 携带
    entry('token-meter', '@deepseek-ai/dsh-token-meter'),
    entry('session-projection', '@deepseek-ai/dsh-session-projection'),
    // info 可继续子代理的 list_agents 与 send_message 解析 sessionQuery（0.1.2 前走 sessionProjections）
    entry('session-query', '@deepseek-ai/dsh-session-query'),
    // info 均无配置：pruner 默认值与 dsh 基础包一致（8192/4096/1024 字符）；
    // info compaction 在 contextWindow 的 80% 自动触发并经路由模型摘要
    entry('tool-result-pruner', '@deepseek-ai/dsh-compaction-tool-result-pruner'),
    entry('compaction-basic', '@deepseek-ai/dsh-compaction-basic'),
    // info 斜杠命令（经 bridge command 帧由宿主分发）：/compact + /goal
    entry('commands', '@deepseek-ai/dsh-commands'),
    entry('command-compact', '@deepseek-ai/dsh-command-compact'),
    // info 目标域：模型侧 goal 工具/提示段与会话内延续；
    // info 回合以自主只读回合到达宿主（adapter beginTurn 契约）；
    // info 每次恢复时解除激活，重启绝不无提示地继续目标
    entry('goal', '@deepseek-ai/dsh-goal'),
    entry('tool-goal', '@deepseek-ai/dsh-tool-goal'),
    entry('goal-round-driver', '@deepseek-ai/dsh-goal-round-driver'),
    entry('command-goal', '@deepseek-ai/dsh-command-goal'),
    entry('subagent', '@deepseek-ai/dsh-subagent'),
    entry('subagent-spawn', '@deepseek-ai/dsh-subagent-spawn-in-process', { providerName: 'spawn' }),
    entry('subagent-fork', '@deepseek-ai/dsh-subagent-fork-in-process', { providerName: 'fork' }),
    // info send_message + interrupt_agent，以及 list_agents 背后的持久子代理目录
    // info（0.1.2 起 tool-subagent-report 已并入 tool-subagent-control）
    entry('tool-subagent-control', '@deepseek-ai/dsh-tool-subagent-control'),
    entry('tool-subagent-list-agents', '@deepseek-ai/dsh-tool-subagent-control/list-agents'),
    // info 工厂拆分：spawn 子代理可延续后台优先；fork 子代理保持一次性前台
    entry('tool-subagent', '@deepseek-ai/dsh-tool-subagent', {
      provider: 'spawn',
      toolName: 'subagent',
      backgroundMode: 'continuable',
      toolFilter: { deny: ['exit_plan_mode'] },
    }),
    entry('tool-subagent-fork', '@deepseek-ai/dsh-tool-subagent', {
      provider: 'fork',
      toolName: 'subagent_fork',
      backgroundMode: 'one-shot',
      enableRunInBackground: false,
      toolFilter: { deny: ['exit_plan_mode'] },
    }),
    // info plan 审阅经 bridge 的 user-questions 请求到达宿主；
    // info plan 强制本身位于 bridge 策略（dsh plan-mode 仅为指引）
    entry('user-questions', '@deepseek-ai/dsh-user-questions'),
    entry('plan-mode', '@deepseek-ai/dsh-plan-mode', { section: DSH_PLAN_MODE_SECTION }),
    entry('sessions', '@deepseek-ai/dsh-session-persistence-jsonl', { root: input.sessionsRoot }),
    entry('yuan-bridge', '@yuan-platform/dsh-bridge/plugin'),
  ];

  // info 可选插件追加（官方走白名单 specifier，用户走 file URL；id 去重；非法条目抛错 fail-closed）
  const baseIds = new Set(entries.map((item) => item.id));
  for (const extra of input.extraPlugins ?? []) {
    if (baseIds.has(extra.id)) continue;
    if (extra.fileUrl) {
      entries.push({ id: extra.id, name: extra.fileUrl, ...(extra.config ? { config: extra.config } : {}) });
      continue;
    }
    if (extra.specifier) {
      entries.push(entry(extra.id, extra.specifier, extra.config));
      continue;
    }
    throw new Error(`dsh extra plugin "${extra.id}" requires specifier or fileUrl`);
  }

  return (
    '# Generated by yuan-platform for one dsh runtime connection. stdout is JSON-RPC; no stdout loggers.\n' +
    // info lineWidth 0：长标量（人格、file URL）绝不跨行折行
    stringify(entries, { lineWidth: 0 })
  );
}
