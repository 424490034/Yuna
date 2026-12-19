// info 编码 CLI ACP 对话 handler：CodeCliAcpService 单例 + 10 路由入参校验
// info spawn 规格复用现有链路（mise bin 解析 + buildLaunchEnv 凭证注入）；权限路由 W4 内接线

import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, isAbsolute, join, normalize, relative, resolve } from 'node:path';
import type {
  AcpElicitationValue,
  AcpErrorKind,
  AcpEventPayload,
  AcpPromptBlock,
  AcpSessionInit,
  CliSpawnSpec,
  PendingElicitation,
  PendingPermission,
} from '../../../../../shared/types/codeCliAcp';
import type { CodeCli, CodeCliAcpPreset, CliProviderConfig, ResolvedProviderConfig } from '../../../../../shared/types/codeCli';
import { CODE_CLI_TOOL_PRESET_MAP, isAcpFirstBatchCli } from '../../../../../shared/data/presets/codeCliTools';
import { isFileConfiguredCli } from '../../../../../shared/types/codeCli';
import { ensureAcpAdapter, getAcpAdapterState, hasAcpAdapter } from './codeCli/acpAdapter';
import { probeSystemExecutable } from '../../../aiRuntime/codeCli/systemProbe';
import { logWarning } from '../../../logger';
import { buildAcpSkillIndex } from '../../../codeCliAcp/acpPreludeCore';
import { CodeCliAcpService, AcpServiceError } from '../../../codeCliAcp/service';
import { mergeAcpDeferredPromptBlocks } from '../../../codeCliAcp/acpDeferredPromptCore';
import { buildAcpSpawnEnv } from '../../../codeCliAcp/spawn-env';
import { applyLaunchPolicy } from '../../../codeCliAcp/launch-policy';
import { buildLaunchEnv, resolveToolProvider, applyGatewayOverride, resolveGatewayRuntime, resolveProviderConfig, resolveProviderConfigBlock } from './codeCli/runtime';
import { resolveLaunchCapability } from '../../../aiRuntime/codeCli/launchCapabilityCore';
// info 编码 CLI 配置写入在调用时动态加载：writeConfig 会经网关运行时拉入 ESM-only 服务端依赖，
// info 静态引入会把该依赖带到任意 require(codeCliAcp) 的调用方（如线程删除关闭 ACP 会话）

// info 面板工具状态存储（per-provider configBlob 读取）；静态 import 与 writeConfig 等模块一致，无加载期副作用
import { BinaryPreferenceStore } from '../../store/ai/binaryPreference';
// info 对话框条目驱动解析依赖：IDE 设置快照（模型条目/本地 provider）+ 平台账户缓存反解（与 ideChatService 同口径）
import { StoreStorageKey } from '../../../../consts';
import { getIdeYunaSettingsStore } from '../../../aiRuntime/ide/chat/ideYunaSettingsStore';
import { resolveIdeModelFromPlatformAccounts } from '../../../aiRuntime/ide/chat/idePlatformModelResolver';
import {
  ensureOpenClawAccountCacheFresh,
  getCachedOpenClawAccounts,
} from '../../../aiRuntime/ide/chat/openclawAccountCache';

// info 服务单例（懒创建：依赖主进程事件广播在 W4 接线后可用）
let serviceInstance: CodeCliAcpService | null = null;

// info 进程注册表实例（initCodeCliAcp 启动接线；spawn 登记/kill 注销）
interface AcpProcessRegistryLike {
  // info 登记子进程
  register: (entry: { pid: number; threadId: string; cliId: CodeCli; registeredAt: number }) => void;
  // info 注销子进程
  unregister: (pid: number) => void;
  // info 应用退出时刷新未落盘的进程登记
  flush?: () => Promise<void>;
  // info 进程退出兜底同步刷新
  flushSync?: () => void;
}
let processRegistry: AcpProcessRegistryLike | null = null;
// info 进程退出兜底只注册一次
let exitFlushRegistered = false;

// info 事件广播回调（由主进程启动接线注入；缺省丢弃）
let eventPublisher: ((payload: AcpEventPayload) => void) = () => undefined;

// info 注入事件广播（主进程启动时调用）
export function setAcpEventPublisher(publish: (payload: AcpEventPayload) => void): void {
  eventPublisher = publish;
}

// info ACP 事件旁路监听（终端域路由桥接消费；与窗口广播并行）
const eventTaps = new Set<(payload: AcpEventPayload) => void>();

// info 注册 ACP 事件监听（返回退订函数）
export function addAcpEventTap(tap: (payload: AcpEventPayload) => void): () => void {
  eventTaps.add(tap);
  return () => {
    eventTaps.delete(tap);
  };
}

// info 终端域路由线程集合（这类线程不写渲染层可见 binding，终端面板继续消费 chat 事件契约）
const terminalRoutedThreads = new Set<string>();

// info 标记线程走终端域 ACP 路由
export function markTerminalRoutedThread(threadId: string): void {
  terminalRoutedThreads.add(threadId);
}

// info 解除终端域路由标记（会话关闭/线程删除联动；防进程级粘滞）
export function unmarkTerminalRoutedThread(threadId: string): void {
  terminalRoutedThreads.delete(threadId);
}

// info 启动接线：广播注入 + 孤儿进程收割（应用启动时调用一次）
export async function initCodeCliAcp(): Promise<void> {
  // info 广播：复用 yuna 多窗口广播通道（ide-chat:event 消费端按 source 过滤）
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { broadcastToYunaWindows } = require('../../../routerWin/ide/yunaAppWindow') as typeof import('../../../routerWin/ide/yunaAppWindow');
    setAcpEventPublisher((payload) => {
      broadcastToYunaWindows('ide-chat:event', payload as never);
    });
  } catch {
    // info 窗口层未就绪（启动早期/测试环境）：保持缺省丢弃
  }
  // info 孤儿收割：注册表残留条目校验后强杀（taskkill /T /F），防上次崩溃残留 CLI 进程
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { createProcessRegistry } = require('../../../codeCliAcp/process-registry') as typeof import('../../../codeCliAcp/process-registry');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { exec } = require('node:child_process') as typeof import('node:child_process');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { app } = require('electron') as typeof import('electron');
    const registry = createProcessRegistry(join(app.getPath('userData'), 'codecli-acp', 'registry.json'));
    // info 保存注册表实例：新建连接 spawn 后登记 pid，进程退出后注销（真正启用孤儿收割）
    processRegistry = registry;
    // info 进程异常退出时同步刷新登记缓存，避免未落盘条目丢失
    if (!exitFlushRegistered) {
      exitFlushRegistered = true;
      process.once('exit', () => processRegistry?.flushSync?.());
    }
    const presets = CODE_CLI_TOOL_PRESET_MAP;
    await registry.reapOrphansOnBoot(async (entry) => {
      // info 校验：进程存活且命令行含对应 CLI/adapter 可执行名才判定孤儿
      const preset = presets[entry.cliId];
      if (!preset) {
        return false;
      }
      const needles = [preset.executable, preset.acp?.acpBinName].filter((n): n is string => Boolean(n));
      try {
        const stdout = await new Promise<string>((resolve, reject) => {
          exec(
            `powershell -NoProfile -Command "(Get-CimInstance Win32_Process -Filter \\"ProcessId=${entry.pid}\\").CommandLine"`,
            { windowsHide: true },
            (err, out) => (err ? reject(err) : resolve(String(out))),
          );
        });
        const alive = stdout.trim().length > 0;
        const matches = needles.some((n) => stdout.includes(n));
        if (alive && matches) {
          await new Promise<void>((resolve) => {
            exec(`taskkill /PID ${entry.pid} /T /F`, { windowsHide: true }, () => resolve());
          });
          return true;
        }
        return false;
      } catch {
        // info 查询失败（进程已退出）：无需收割
        return false;
      }
    });
  } catch (error) {
    // info 收割失败不阻塞启动
    // eslint-disable-next-line no-console
    console.warn('[codeCliAcp] orphan reap failed:', error instanceof Error ? error.message : error);
  }
}

// info 取服务单例
function getService(): CodeCliAcpService {
  if (!serviceInstance) {
    serviceInstance = new CodeCliAcpService({
      publish: (payload) => {
        eventPublisher(payload);
        // info 旁路监听：事件桥接映射为 chat 流事件（异常不影响窗口广播）
        for (const tap of [...eventTaps]) {
          try {
            tap(payload);
          } catch {
            // info 监听异常静默（不阻塞其它消费者）
          }
        }
      },
      // info 进程注册表：spawn 登记 / 退出注销（启动期孤儿收割依据）
      onProcessSpawn: ({ pid, threadId, cliId }) => {
        processRegistry?.register({ pid, threadId, cliId, registeredAt: Date.now() });
      },
      onProcessExit: (pid) => {
        processRegistry?.unregister(pid);
      },
      // info T20：binding 变更回写会话存储（sid 固化/gen 递增/配置变更）
      onBindingPersist: (binding) => {
        // info 终端域路由线程不暴露 binding：渲染层仍按 chat:send 契约消费事件
        if (terminalRoutedThreads.has(binding.threadId)) {
          return;
        }
        try {
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          const { persistIdeAcpBinding } = require('../ideAsync/chatRpc') as typeof import('../ideAsync/chatRpc');
          persistIdeAcpBinding(binding);
        } catch {
          // info 存储层不可用（测试环境）：跳过持久化
        }
      },
      // info ACP 用量快照恢复（重载/重启后不重复计历史成本）
      readAcpUsageSnapshot: (threadId: string) => {
        try {
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          const { readIdeAcpUsage } = require('../ideAsync/chatRpc') as typeof import('../ideAsync/chatRpc');
          return readIdeAcpUsage(threadId);
        } catch {
          return null;
        }
      },
      // info ACP 用量快照落盘（成本归因可回读数据源）
      persistAcpUsageSnapshot: (threadId: string, snapshot) => {
        try {
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          const { persistIdeAcpUsage } = require('../ideAsync/chatRpc') as typeof import('../ideAsync/chatRpc');
          persistIdeAcpUsage(threadId, snapshot);
        } catch {
          // info 存储层不可用（测试环境）：跳过持久化
        }
      },
      // info 回合末用量增量入账：与内置轮同口径写 usageStats（单次去重键防重放）
      onAcpUsage: (input) => {
        try {
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          const { recordUsageEvent } = require('../../../aiRuntime/ide/chat/usageStatsService') as typeof import('../../../aiRuntime/ide/chat/usageStatsService');
          recordUsageEvent({
            at: input.at,
            modelId: input.modelId,
            threadId: input.threadId,
            purpose: 'turn',
            input: input.usage.inputTokens,
            output: input.usage.outputTokens,
            cacheRead: input.usage.cacheReadTokens,
            cacheWrite: input.usage.cacheWriteTokens,
            usageKey: input.usageKey,
          });
        } catch {
          // info 统计层不可用（测试环境）：跳过记账
        }
      },
      // info 线程真实子代理成本（S9 子代理轮事件 → 树成本；与父会话轮重合计入重合部分）
      readAcpSubagentSpend: (threadId: string) => {
        try {
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          const { readIdeUsageEvents } = require('../../../aiRuntime/ide/chat/usageStatsService') as typeof import('../../../aiRuntime/ide/chat/usageStatsService');
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          const { computeEventCost } = require('../../../petDesktop/petUsageCost') as typeof import('../../../petDesktop/petUsageCost');
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          const { analyzeAcpSubagentSpend } = require('../../../codeCliAcp/acpUsageCostCore') as typeof import('../../../codeCliAcp/acpUsageCostCore');
          const events = readIdeUsageEvents()
            .filter((event) => event.threadId === threadId)
            .map((event) => ({
              id: event.usageKey ?? `${event.at}:${event.modelId}:${event.purpose ?? 'turn'}`,
              at: event.at,
              modelId: event.modelId,
              inputTokens: event.input ?? 0,
              outputTokens: event.output ?? 0,
              cacheReadTokens: event.cacheRead ?? 0,
              cacheWriteTokens: event.cacheWrite ?? 0,
              cost: computeEventCost(event, [], undefined).total,
              ...(event.usageKey ? { usageKey: event.usageKey } : {}),
              ...(event.purpose ? { purpose: event.purpose } : {}),
            }));
          const result = analyzeAcpSubagentSpend(events);
          return { treeCost: result.treeCost, overlapCost: result.overlapCost };
        } catch {
          return null;
        }
      },
      // info 回合终结接线：assistant 正文落库（与内置 agent 历史同构；空文本由存储层跳过）
      onTurnFinished: (threadId, assistantText, cliId) => {
        try {
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          const { appendIdeAcpAssistantMessage } = require('../ideAsync/chatRpc') as typeof import('../ideAsync/chatRpc');
          appendIdeAcpAssistantMessage(threadId, assistantText, cliId);
        } catch {
          // info 存储层不可用（测试环境）：跳过落库
        }
      },
      // info C3：握手能力缓存回写（按 cliId 落库；存储层不可用时跳过）
      persistHandshake: (cliId, snapshot) => {
        try {
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          const { AcpHandshakeCatalogStore } = require('../../store/ai/acpHandshakeCatalog') as typeof import('../../store/ai/acpHandshakeCatalog');
          AcpHandshakeCatalogStore.saveCliSnapshot(cliId, snapshot).catch((error: unknown) => {
            // info 落库失败不阻断连接流程，仅留痕（防未处理拒绝）
            logWarning(error, `[codeCliAcp] 握手能力快照落库失败 cliId=${cliId}`);
          });
        } catch {
          // info 存储层不可用（测试环境）：跳过持久化
        }
      },
      createConnection: async (threadId, cliId, preset, mode, model) => {
        // info 延迟 require：避免模块加载期建立完整 spawn 依赖链（测试与真实路径隔离）
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { createAcpConnection } = require('../../../codeCliAcp/connection') as typeof import('../../../codeCliAcp/connection');
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { createCliDialect } = require('../../../codeCliAcp/dialect') as typeof import('../../../codeCliAcp/dialect');
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { normalizeSessionUpdate } = require('../../../codeCliAcp/normalize') as typeof import('../../../codeCliAcp/normalize');
        // info 首次启动走 handler 注入的一次性覆盖；唤醒/重启按 binding.model 重新解析，避免回落面板 current 供应商
        let credentialOverride = pendingCredentialOverrides.get(threadId);
        if (!credentialOverride && model) {
          try {
            credentialOverride = (await resolveAcpCredentialSource(cliId, model)) ?? undefined;
          } catch (error) {
            // info 线程模型目录失效：回退面板链路（不阻断唤醒），并在日志留痕
            // eslint-disable-next-line no-console
            console.warn(
              `[codeCliAcp:${threadId}] credential re-resolve failed:`,
              error instanceof Error ? error.message : String(error),
            );
          }
        }
        const spec = await getSpawnSpecInternal(cliId, mode, credentialOverride);
        // info 客户端声明的平台 MCP server 随 session/new|load 下发，并与启动超时窗口共用同一批配置
        let mcpServers: import('../../../../../shared/types/codeCliAcp').AcpMcpServer[] = [];
        try {
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          const { McpServerStore } = require('../../store/ai/mcp') as typeof import('../../store/ai/mcp');
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          const { buildAcpMcpServers } = require('../../../codeCliAcp/acpMcpServersCore') as typeof import('../../../codeCliAcp/acpMcpServersCore');
          mcpServers = buildAcpMcpServers(await McpServerStore.getAll());
        } catch {
          // info 存储层不可用时不下发 MCP 声明，不阻塞会话创建
        }
        const conn = createAcpConnection({
          cliId: String(cliId),
          spec,
          handshakeTimeoutMs: preset.handshakeTimeoutMs,
          mcpServers,
          dialect: createCliDialect(),
          normalize: normalizeSessionUpdate,
          events: {
            onUpdate: () => undefined,
            onPermissionRequest: () => undefined,
            onExit: () => undefined,
            // info stderr 诊断日志（此前丢弃导致 CLI 崩溃无据可查）；截断防刷屏；分类标注未安装/认证等
            onStderr: (chunk: string) => {
              // eslint-disable-next-line @typescript-eslint/no-require-imports
              const { extractStderrError } = require('../../../codeCliAcp/stderr-extract') as typeof import('../../../codeCliAcp/stderr-extract');
              // eslint-disable-next-line @typescript-eslint/no-require-imports
              const { planNpxCacheRepair } = require('../../../codeCliAcp/npx-repair') as typeof import('../../../codeCliAcp/npx-repair');
              const classified = extractStderrError(chunk);
              const repair = planNpxCacheRepair(chunk);
              // eslint-disable-next-line no-console
              console.warn(
                `[codeCliAcp:${threadId}] ${new Date().toISOString()} stderr:`,
                chunk.slice(0, 800).trim(),
                classified ? `[${classified.kind}]` : '',
                repair.shouldRepair ? `[npx-repair:${repair.reason}]` : '',
              );
            },
          },
        });
        // info 直接返回真实连接：事件回调为可写属性（onUpdate/onExit/onPermissionRequest），由 service.buildConnection 接线覆盖
        return conn as never;
      },
      getSpawnSpec: (cliId, mode) => getSpawnSpecInternal(cliId, mode),
      // info T47：换绑交接摘要来源（宿主 transcript）
      readHandoffSummary: (threadId: string) => {
        try {
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          const { readIdeAcpHandoffSummary } = require('../ideAsync/chatRpc') as typeof import('../ideAsync/chatRpc');
          return readIdeAcpHandoffSummary(threadId);
        } catch {
          return null;
        }
      },
      getPreset: (cliId) => getPresetInternal(cliId),
      readWorkspaceContext: async (cwd: string) => {
        // info prelude 上下文：工作区路径 + AGENTS.md 摘要（截断 2KB）+ 技能清单（暂无清单来源留空）
        let agentsDigest = '';
        if (cwd) {
          try {
            const agentsPath = join(cwd, 'AGENTS.md');
            if (existsSync(agentsPath)) {
              agentsDigest = readFileSync(agentsPath, 'utf-8').slice(0, 2048);
            }
          } catch {
            // info 读取失败保持空摘要（不阻塞发送）
          }
        }
        // info 技能索引：工作区/用户目录汇总后限长渲染，供首轮 prelude 注入
        let skillIndex = '';
        if (cwd) {
          try {
            skillIndex = await buildAcpSkillIndex(cwd);
          } catch {
            // info 技能扫描失败不阻断会话
          }
        }
        return { workspace: cwd, agentsDigest, skillIndex };
      },
    });
  }
  return serviceInstance;
}

// info 首批 ACP 开放范围守卫（非白名单在入口直接拒绝，预设数据保留供后续放开）
function requireAcpFirstBatchCli(cliId: string): void {
  if (!isAcpFirstBatchCli(cliId)) {
    throw new AcpServiceError('unknown', `CLI ${cliId} 暂未开放 ACP 对话`);
  }
}

// info 启动前确保 adapter 就绪（Claude 为 adapter 型；OpenCode native 型 no-op）
async function ensureAcpAdapterReady(cliId: CodeCli): Promise<void> {
  if (!hasAcpAdapter(cliId)) {
    return;
  }
  const adapter = await ensureAcpAdapter(cliId);
  if (!adapter.ok) {
    throw new AcpServiceError(
      'not_installed',
      adapter.message ?? `ACP adapter 未安装：${cliId}`,
    );
  }
}

// info 取 CLI 的 ACP 预设（未接入 ACP 的 CLI 抛错）
function getPresetInternal(cliId: CodeCli): CodeCliAcpPreset {
  const preset = CODE_CLI_TOOL_PRESET_MAP[cliId]?.acp;
  if (!preset) {
    throw new AcpServiceError('unknown', `CLI ${cliId} 未接入 ACP`);
  }
  return preset;
}

// info 对话框模型驱动的凭证覆盖（handler 解析 → createConnection 消费，按 threadId 一次性传递）
interface AcpCredentialOverride {
  // info 以所选模型条目解析出的凭证（model 已覆盖为裸模型 id）
  resolved: ResolvedProviderConfig;
  // info 所选裸模型 id，默认选中兜底匹配用
  apiModelId: string;
  // info 写盘/面板联动目标提供商 id（平台条目=账户 id；本地条目=本地 provider id）
  providerId: string;
  // info 条目元数据透传（builders 写模型展示名/上下文窗口）
  modelMeta?: { modelLabel?: string; contextWindow?: number };
  // info enable 语义：平台条目联动面板 current；本地条目不在 CLI 面板账户体系内，不联动
  updateCurrent: boolean;
}

// info 凭证覆盖暂存（threadId → 覆盖）：ensureSession 期间由 createConnection 读取，结束后清理
const pendingCredentialOverrides = new Map<string, AcpCredentialOverride>();

// info 对话框模型 id 的三种目录形态（与渲染层 UserModelEntry.id 同口径）：
// info ① uuid 本地条目 id ② ocm-<accountKey>-<model> 平台分组条目 ③ providerId/model 复合直传（CLI config id 场景）

// info 写盘型 CLI 的结构化写盘准备（configBlob 读取 + 能力开关应用 + 网关同口径判定 + enable 联动入参）
async function prepareFileCliWrite(
  cliId: CodeCli,
  providerId: string,
  apiModelId: string,
  updateCurrent: boolean,
  modelMeta?: { modelLabel?: string; contextWindow?: number },
): Promise<void> {
  // info per-provider 配置块（面板保存的自定义参数 + 能力开关）；存储层不可用（测试环境/IO 异常）时按无配置处理
  let configBlob: Record<string, unknown> = {};
  let providerConfigBlock: CliProviderConfig | null = null;
  try {
    const states = await BinaryPreferenceStore.getToolStates();
    providerConfigBlock = states[cliId]?.providers?.[providerId] ?? null;
    configBlob = providerConfigBlock?.config ?? {};
  } catch {
    // info 存储层不可用：无自定义参数
  }
  // info 启动能力解析：per-provider 能力开关（多模态/1M 上下文）应用于模型元数据（与面板写盘同口径）
  const { modelMeta: effectiveModelMeta } = resolveLaunchCapability({
    providerConfig: providerConfigBlock,
    modelMeta,
  });
  // info 网关判定与 spawn 链路同口径：网关运行时可用即走网关写盘（真实 key 不落盘）
  const gateway = (await resolveGatewayRuntime()) !== null;
  // info 延迟加载配置写入模块（避免模块加载期拉入 ESM-only 网关依赖）
  const { writeForProvider } = await import('./codeCli/writeConfig');
  const result = await writeForProvider({
    toolId: cliId,
    providerId,
    config: configBlob,
    model: apiModelId,
    gateway,
    modelMeta: effectiveModelMeta,
    updateCurrent,
  });
  if (!result.ok) {
    throw new AcpServiceError('unknown', `编码 CLI 配置写入失败: ${result.message}`);
  }
}

// info 解析对话框模型驱动的凭证来源（条目驱动，与 ideChatService 模型解析同口径）：
// info ① 条目命中：平台账户条目经账户缓存反解 accountId → resolveProviderConfig（凭证+备用模型全量）；
// info   本地 provider 条目用快照凭证 + requestName（本地 id 不在 CLI 面板账户体系，不联动 current）
// info ② 条目缺失：含 '/' 按 providerId/model 直解兼容；ocm- 前缀条目失效明确报错；其余裸 id 沿用既有 setConfig 语义
// info 写盘型 CLI 在 spawn 前执行一次结构化写盘（CLI 自身上报主模型+备用模型）；env 型凭证直接以解析结果构建
async function resolveAcpCredentialSource(cliId: CodeCli, model: string): Promise<AcpCredentialOverride | null> {
  const toolPreset = CODE_CLI_TOOL_PRESET_MAP[cliId];
  if (!toolPreset) return null;

  // info IDE 设置快照：模型条目 + 本地 provider 凭证（与渲染层 UserModelEntry/UserLlmProvider 同构）
  const snapshot = getIdeYunaSettingsStore().get(StoreStorageKey.IdeYunaSettingsStore) as
    | {
        models?: {
          providers?: Array<{
            id: string;
            displayName?: string;
            paradigm?: string;
            apiKey?: string;
            baseURL?: string;
            migratedToAccountId?: string;
          }>;
          entries?: Array<{
            id: string;
            providerId: string;
            displayName?: string;
            requestName?: string;
            contextWindowTokens?: number;
          }>;
        };
      }
    | undefined;
  const entry = (snapshot?.models?.entries ?? []).find((e) => e.id === model);

  // info 分支一：条目缺失的兼容语义
  if (!entry) {
    const sepIndex = model.indexOf('/');
    if (sepIndex > 0 && sepIndex < model.length - 1) {
      // info providerId/model 复合直传（CLI config id 或旧格式）：按提供商直解
      const providerId = model.slice(0, sepIndex);
      const apiModelId = model.slice(sepIndex + 1);
      const provider = await resolveProviderConfig(providerId);
      if (!provider) {
        throw new AcpServiceError('unknown', `模型目录提供商不可用: ${providerId}（请在设置中启用该提供商）`);
      }
      if (isFileConfiguredCli(toolPreset.id)) {
        await prepareFileCliWrite(cliId, providerId, apiModelId, true);
      }
      return {
        resolved: { ...provider, model: apiModelId },
        apiModelId,
        providerId,
        updateCurrent: true,
      };
    }
    if (model.startsWith('ocm-')) {
      // info 平台分组条目 id 形状但条目已失效：明确报错，禁止整串目录 id 下发 CLI
      throw new AcpServiceError('unknown', `模型条目不存在: ${model}（请在设置中检查该模型）`);
    }
    // info 其余裸 id：CLI 自身 config id 直传场景，沿用既有 setConfig 语义
    return null;
  }

  // info 分支二：条目驱动解析（模型元数据统一透传 builders）
  const modelMeta = {
    modelLabel: entry.displayName,
    contextWindow: entry.contextWindowTokens,
  };
  const provider = (snapshot?.models?.providers ?? []).find((p) => p.id === entry.providerId);
  ensureOpenClawAccountCacheFresh();
  const platform = resolveIdeModelFromPlatformAccounts(
    {
      entry,
      provider: provider
        ? {
            providerId: provider.id,
            apiKey: provider.apiKey,
            migratedToAccountId: provider.migratedToAccountId,
          }
        : null,
    },
    getCachedOpenClawAccounts(),
  );

  // info 平台账户条目：accountId → 账户凭证 + fallbackModels（enable 语义联动面板 current）
  if (platform) {
    const resolved = await resolveProviderConfig(platform.accountId);
    if (!resolved) {
      throw new AcpServiceError('unknown', `模型目录提供商不可用: ${platform.accountId}（请在设置中启用该提供商）`);
    }
    if (isFileConfiguredCli(toolPreset.id)) {
      await prepareFileCliWrite(cliId, platform.accountId, platform.modelId, true, modelMeta);
    }
    return {
      resolved: { ...resolved, model: platform.modelId },
      apiModelId: platform.modelId,
      providerId: platform.accountId,
      modelMeta,
      updateCurrent: true,
    };
  }

  // info 本地 provider 条目：快照凭证 + requestName 裸名（无备用模型概念，不联动面板）
  if (!provider) {
    throw new AcpServiceError('unknown', `模型「${entry.displayName || entry.id}」缺少 Provider 配置`);
  }
  const apiKey = typeof provider.apiKey === 'string' ? provider.apiKey.trim() : '';
  if (!apiKey) {
    throw new AcpServiceError('unknown', `Provider「${provider.displayName || provider.id}」未配置 API Key`);
  }
  const requestName = (entry.requestName ?? '').trim();
  if (!requestName) {
    throw new AcpServiceError('unknown', `模型「${entry.displayName || entry.id}」未配置请求名称`);
  }
  // info 渲染层范式 → aiRuntime API 协议映射（与 ideChatService 本地分支同语义）
  const apiProtocol =
    provider.paradigm === 'anthropic'
      ? ('anthropic-messages' as const)
      : provider.paradigm === 'gemini'
        ? ('google-gemini' as const)
        : ('openai-completions' as const);
  if (isFileConfiguredCli(toolPreset.id)) {
    await prepareFileCliWrite(cliId, entry.providerId, requestName, false, modelMeta);
  }
  return {
    resolved: {
      apiKey,
      baseUrl: provider.baseURL ?? null,
      model: requestName,
      providerName: provider.displayName || provider.id,
      apiProtocol,
      fallbackModels: [],
    },
    apiModelId: requestName,
    providerId: entry.providerId,
    modelMeta,
    updateCurrent: false,
  };
}

// info 合成 spawn 规格：mise bin（acpBinName 优先，回退 executable）+ 运行 env 注入（安装态分支 + 凭证）
// info credentialOverride：对话框模型驱动启动时以所选提供商凭证替代面板链路解析
async function getSpawnSpecInternal(
  cliId: CodeCli,
  mode?: string | null,
  credentialOverride?: AcpCredentialOverride,
): Promise<CliSpawnSpec> {
  const toolPreset = CODE_CLI_TOOL_PRESET_MAP[cliId];
  if (!toolPreset) {
    throw new AcpServiceError('not_installed', `未知 CLI ${cliId}`);
  }
  const acpPreset = toolPreset.acp;
  // info adapter 型用 acpBinName（mise 解析），native 型用 CLI executable
  const command = acpPreset?.kind === 'adapter' && acpPreset.acpBinName ? acpPreset.acpBinName : toolPreset.executable;
  let args = acpPreset?.acpArgs ?? [];
  // info ACP 启动副指令：对话框驱动用所选供应商，否则回落面板当前供应商（与面板/终端同口径存储）；
  // info 仅 native 形态（CLI 本体进程）追加——adapter 形态进程是协议桥接器，
  // info 透传 CLI 私有 flag 会被桥接器拒参导致 ACP 启动失败；不安全副指令经白名单校验直接拒绝 spawn
  if (acpPreset?.kind === 'native') {
    const providerConfigBlock = await resolveProviderConfigBlock(
      cliId,
      credentialOverride?.providerId,
    );
    const { parameters } = resolveLaunchCapability({
      providerConfig: providerConfigBlock,
    });
    if (parameters) {
      // info 副指令已过白名单（无引号/shell 元字符），按空白分词并入 argv
      args = [...args, ...parameters.split(/\s+/)];
    }
  }
  // info 凭证注入：复用现有 provider 解析 + 网关覆盖 + 启动 env 构建；对话框驱动时以覆盖凭证优先
  let credentialEnv: Record<string, string> = {};
  try {
    const resolved = credentialOverride?.resolved ?? (await resolveToolProvider(cliId));
    if (resolved) {
      const gateway = await resolveGatewayRuntime();
      if (gateway) {
        credentialEnv = buildLaunchEnv(toolPreset, applyGatewayOverride(resolved, gateway, cliId));
      } else {
        credentialEnv = buildLaunchEnv(toolPreset, resolved);
      }
    }
  } catch {
    // info provider 未配置：空凭证 env（CLI 自带登录态/无凭证场景）
  }
  // info 安装态分支：系统安装保留用户 mise 环境（shims/隔离目录不注入），托管安装走隔离合成
  const isSystemInstall = await isSystemInstallInternal(cliId);
  // info 系统安装解析为绝对路径：Windows 上 npm 全局产物是 .cmd/.bat shim，
  // info 裸名 spawn 只按 .exe 解析会 ENOENT；解析后由 spawner 按批处理包装执行
  let resolvedCommand = command;
  if (isSystemInstall) {
    try {
      const systemPath = await probeSystemExecutable(command);
      if (systemPath) resolvedCommand = systemPath;
    } catch {
      // info 探测失败保留裸名（spawn 失败由启动错误分类兜底提示）
    }
  }
  // info [acp-timing] 临时插桩：YUNA_ACP_TIMING=1 时向 omp 子进程注入调试 env
  // info - PI_DEBUG_STARTUP=1：logger.time 各 op（prompt:usagePreflight/prepareAgentStart 等）以 [startup] 标记流式写 stderr
  // info - OMP_LOG_LEVEL=debug：omp 文件日志（~/.omp/logs）记录 debug 级事件
  const timingDebugEnv: Record<string, string> = process.env.YUNA_ACP_TIMING === '1'
    ? { PI_DEBUG_STARTUP: '1', OMP_LOG_LEVEL: 'debug' }
    : {};
  const spec: CliSpawnSpec = {
    command: resolvedCommand,
    args,
    env: {
      ...buildAcpSpawnEnv(credentialEnv, { isSystemInstall }),
      ...timingDebugEnv,
    },
    cwd: process.cwd(),
    ...(isSystemInstall ? { envMode: 'system' as const } : {}),
  };
  // info T10：按 CLI 与当前模式应用 launch policy（codex 沙盒等）
  return applyLaunchPolicy(spec, { cliId, mode });
}

// info 判定 CLI 是否系统安装（installed-system）；存储层不可用时按未安装处理（走托管合成兜底）
async function isSystemInstallInternal(cliId: CodeCli): Promise<boolean> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { BinaryPreferenceStore } = require('../../store/ai/binaryPreference') as typeof import('../../store/ai/binaryPreference');
    const states = await BinaryPreferenceStore.getToolStates();
    return states[cliId]?.installStatus === 'installed-system';
  } catch {
    return false;
  }
}

// info 统一错误出口：AcpServiceError → { errorKind, message }
function toErrorResponse(error: unknown): { error: { errorKind: AcpErrorKind; message: string } } {
  if (error instanceof AcpServiceError) {
    return { error: { errorKind: error.errorKind, message: error.message } };
  }
  return { error: { errorKind: 'unknown', message: String(error) } };
}

// info HTTP 通道入参解包：nodeServer registerRouter 统一传 { requestBody: { body } }（ideAsync rpc 相同形状）；
// info 兼容裸入参（单测直调与既有调用方），无 requestBody 键时原样返回
function unwrapInput<T>(input: unknown): T {
  if (input && typeof input === 'object' && 'requestBody' in (input as Record<string, unknown>)) {
    const reqBody = (input as { requestBody?: { body?: unknown } }).requestBody;
    return (reqBody?.body ?? {}) as T;
  }
  return (input ?? {}) as T;
}

// info 取走线程暂存的后台结果并落可见卡片（合并进下一条 ACP prompt；不自动开轮）
function takeDeferredResultsForAcp(threadId: string): import('../../../aiRuntime/ide/chat/asyncResultMessage').BuiltAsyncResultMessage[] {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const jobs = require('../../../aiRuntime/ide/chat/ideAsyncJobs') as typeof import('../../../aiRuntime/ide/chat/ideAsyncJobs');
    const results = jobs.takeDeferredAsyncResults(threadId);
    if (results.length > 0) {
      try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const chat = require('../ideAsync/chatRpc') as typeof import('../ideAsync/chatRpc');
        for (const result of results) {
          chat.persistDeferredAsyncResultAside(threadId, result);
        }
      } catch {
        // info 存储层不可用：仅注入模型，不落卡片
      }
    }
    return results;
  } catch {
    return [];
  }
}

// info prompt 未发出时送回暂存结果（下一轮重试；可见卡片按 jobId 去重）
function restoreDeferredResultsForAcp(
  threadId: string,
  results: readonly import('../../../aiRuntime/ide/chat/asyncResultMessage').BuiltAsyncResultMessage[],
): void {
  if (results.length === 0) {
    return;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const jobs = require('../../../aiRuntime/ide/chat/ideAsyncJobs') as typeof import('../../../aiRuntime/ide/chat/ideAsyncJobs');
    jobs.restoreDeferredAsyncResults(threadId, results);
  } catch {
    // info 恢复失败不阻塞错误上抛
  }
}

// info 渲染层传入的图片引用（主进程按工作区 cwd 读取并转 base64）
interface AcpPromptImageInput {
  // info 图片类型
  type: 'image';
  // info 相对/绝对路径
  path: string;
  // info 可选 MIME（缺省按扩展名推断）
  mimeType?: string;
}

// info ACP prompt 输入块（文本 + 图片引用）
type AcpPromptInputBlock = { type: 'text'; text: string } | AcpPromptImageInput;

// info 单张图片大小上限（10MB，防上下文/内存失控）
const ACP_IMAGE_MAX_BYTES = 10 * 1024 * 1024;

// info 扩展名 → MIME 映射
const ACP_IMAGE_MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

// info 把渲染层图片引用转为 ACP wire base64 块（限制在工作区内、校验大小与类型）
function toAcpImageBlock(input: AcpPromptImageInput, cwd: string): AcpPromptBlock {
  const absPath = isAbsolute(input.path) ? normalize(input.path) : resolve(cwd, input.path);
  const rel = relative(cwd, absPath);
  if (rel.startsWith('..') || isAbsolute(rel)) {
    throw new AcpServiceError('invalid_params', `图片路径越界: ${input.path}`);
  }
  if (!existsSync(absPath)) {
    throw new AcpServiceError('resource_not_found', `图片不存在: ${input.path}`);
  }
  const stat = statSync(absPath);
  if (!stat.isFile()) {
    throw new AcpServiceError('invalid_params', `图片不是文件: ${input.path}`);
  }
  if (stat.size > ACP_IMAGE_MAX_BYTES) {
    throw new AcpServiceError('invalid_params', `图片超过 10MB: ${input.path}`);
  }
  const mimeType = input.mimeType || ACP_IMAGE_MIME_BY_EXT[extname(absPath).toLowerCase()];
  if (!mimeType || !mimeType.startsWith('image/')) {
    throw new AcpServiceError('invalid_params', `不支持的图片类型: ${input.path}`);
  }
  return {
    type: 'image',
    mimeType,
    data: readFileSync(absPath).toString('base64'),
  };
}

// info 入参校验：threadId 必填
function requireThreadId(threadId: unknown): string {
  if (typeof threadId !== 'string' || threadId.length === 0) {
    throw new AcpServiceError('unknown', 'threadId is required');
  }
  return threadId;
}

// info 启动 ACP 会话（cwd 为 IDE 工作区路径；非法路径拒绝，缺省回落主进程 cwd）
export async function acpStartSessionHandler(rawInput: unknown): Promise<AcpSessionInit | { error: { errorKind: AcpErrorKind; message: string } }> {
  // info [acp-timing] startSession 各阶段耗时（仅 YUNA_ACP_TIMING=1 时输出）
  const acpTimingLog = (stage: string, extra?: string): void => {
    if (process.env.YUNA_ACP_TIMING !== '1') return;
    // eslint-disable-next-line no-console
    console.warn(`[acp-timing] ${new Date().toISOString()} ${stage}${extra ? ` ${extra}` : ''}`);
  };
  try {
    const input = unwrapInput<{ threadId: string; cliId: CodeCli; model?: string; cwd?: string }>(rawInput);
    const threadId = requireThreadId(input?.threadId);
    if (!input?.cliId) {
      throw new AcpServiceError('unknown', 'cliId is required');
    }
    requireAcpFirstBatchCli(input.cliId);
    // info 启动前确保 adapter 就绪（缺失时按 pin 补装；失败直接 not_installed，不进入握手）
    await ensureAcpAdapterReady(input.cliId);
    // info cwd 校验：显式传入时必须为已存在目录（IDE 工作区），非法直接拒绝（session cwd 错误会导致 CLI 工具全链错位）
    let resolvedCwd = process.cwd();
    if (typeof input.cwd === 'string' && input.cwd.length > 0) {
      if (!existsSync(input.cwd)) {
        throw new AcpServiceError('unknown', `工作目录不存在: ${input.cwd}`);
      }
      resolvedCwd = input.cwd;
    }
    // info T46 换绑解锁：线程已绑定其他 CLI 时允许切换——由 service.ensureSession 关闭旧会话（清 sid/进程）后以新 cliId 重建
    // info ensure 语义：无会话新建 / dormant 唤醒 / 存活幂等返回（ensure-on-mount 与发送兜底共用入口）
    // info 对话框模型驱动：目录 id（providerId/apiModelId）→ 解析所选提供商凭证（写盘型执行一次结构化写盘，env 型直接构建）；
    // info 目录前缀提供商不可用直接拒绝启动；非目录 id（CLI 配置 id）沿用既有 setConfig 语义
    const credentialSource = input.model
      ? await (async (): Promise<AcpCredentialOverride | null> => {
          // info [acp-timing] 临时插桩：凭证解析计时
          const startedAt = Date.now();
          const model = input.model;
          if (!model) return null;
          const result = await resolveAcpCredentialSource(input.cliId, model);
          acpTimingLog(`startSession:credential ${input.cliId}`, `+${Date.now() - startedAt}ms`);
          return result;
        })()
      : null;
    if (credentialSource) {
      pendingCredentialOverrides.set(threadId, credentialSource);
    }
    try {
      // info ACP 会话建连前先跑有界 MCP 启动窗口：慢 server 不阻塞会话创建，
      // info 窗口外仍在途的连接在会话关闭时由 cancelAcpMcpStartup 关闭
      try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { startAcpMcpStartup } = require('../../../aiRuntime/mcp/acpMcpStartup') as typeof import('../../../aiRuntime/mcp/acpMcpStartup');
        // info 启动窗口与 session/new 下发使用同一批声明，慢 server 在窗口内完成或转后台
        let declaredServerIds: string[] | undefined;
        try {
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          const { McpServerStore } = require('../../store/ai/mcp') as typeof import('../../store/ai/mcp');
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          const { isAcpMcpServerExposed } = require('../../../codeCliAcp/acpMcpServersCore') as typeof import('../../../codeCliAcp/acpMcpServersCore');
          // info 与 session/new 下发声明共用同一筛选规则，避免启动窗口与声明集合漂移
          declaredServerIds = (await McpServerStore.getAll())
            .filter(isAcpMcpServerExposed)
            .map((server) => server.id);
        } catch {
          // info 存储层不可用时沿用全部启用项
        }
        // info [acp-timing] 临时插桩：MCP 启动窗口计时
        const mcpStartedAt = Date.now();
        await startAcpMcpStartup(threadId, undefined, declaredServerIds);
        acpTimingLog('startSession:mcp-startup-window', `+${Date.now() - mcpStartedAt}ms`);
      } catch {
        // info MCP 启动窗口不可用时不影响 ACP 会话创建
      }
      // info [acp-timing] 临时插桩：ensureSession 计时（含 spawn+握手+session/new）
      const ensureStartedAt = Date.now();
      const init = await getService().ensureSession(threadId, input.cliId, resolvedCwd);
      acpTimingLog(`startSession:ensureSession ${input.cliId}`, `+${Date.now() - ensureStartedAt}ms`);
      // info 外部宿主线程标记：后台结果只暂存到下一轮，不自动开隐形轮
      try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const jobs = require('../../../aiRuntime/ide/chat/ideAsyncJobs') as typeof import('../../../aiRuntime/ide/chat/ideAsyncJobs');
        jobs.setAutonomousTurnDeferral(threadId, true);
      } catch {
        // info 投递层不可用（测试环境）：跳过标记
      }
      // info T20：绑定落库（服务端 binding 变更点经 onBindingPersist 增量回写；此处固化首次绑定）
      try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { persistIdeAcpBinding } = require('../ideAsync/chatRpc') as typeof import('../ideAsync/chatRpc');
        // info 从 service 读取当前 binding 快照（含 sid/初始配置）
        persistIdeAcpBinding({
          threadId,
          cliId: input.cliId,
          acpSessionId: init.acpSessionId,
          model: input.model ?? null,
          mode: null,
          gen: 0,
          cwd: resolvedCwd,
        });
      } catch {
        // info 存储层不可用（测试环境）：跳过持久化
      }
      if (credentialSource) {
        // info 默认选中兜底：CLI 上报当前模型与所选模型不一致时纠正为会话模型列表中的目标条目。
        // info 先判定当前值是否已是「提供商限定态」（providerId:apiModelId 或 providerId/apiModelId），
        // info 避免把同后缀的默认提供商模型误判为目标而覆盖已正确的选择。
        const currentModelId = init.currentModelId ?? '';
        const providerQualified = `${credentialSource.providerId}:${credentialSource.apiModelId}`;
        const currentIsDesired =
          currentModelId === credentialSource.apiModelId ||
          currentModelId.includes(providerQualified) ||
          currentModelId.startsWith(`${credentialSource.providerId}/`) &&
            currentModelId.endsWith(`/${credentialSource.apiModelId}`);
        if (currentModelId && !currentIsDesired) {
          // info 匹配优先级：完整请求 id → 提供商限定条目 → 裸模型 id → 后缀 / 冒号限定条目
          const matched =
            init.models.find((m) => m.modelId === input.model) ??
            init.models.find((m) => m.modelId.includes(providerQualified)) ??
            init.models.find((m) => m.modelId === credentialSource.apiModelId) ??
            init.models.find((m) => m.modelId.endsWith(`/${credentialSource.apiModelId}`)) ??
            init.models.find((m) => m.modelId.includes(`:${credentialSource.apiModelId}`));
          if (matched && matched.modelId !== currentModelId) {
            await getService().setConfig(threadId, { model: matched.modelId });
          }
        }
      } else if (input.model) {
        await getService().setConfig(threadId, { model: input.model });
      }
      return init;
    } finally {
      // info 覆盖为一次性传递：ensureSession 结束（含失败）即清理，防跨请求残留
      // info 仅清理自己 set 的覆盖（引用相等）：同线程并发启动时后到覆盖胜出，先到请求不得误删后到凭证
      if (pendingCredentialOverrides.get(threadId) === credentialSource) {
        pendingCredentialOverrides.delete(threadId);
      }
    }
  } catch (error) {
    return toErrorResponse(error);
  }
}

// info 发送消息（异步开回合：立即返回 turnId/msgId，回合后台执行，产出经事件流推送、终结经 turn_finished 收敛）
export async function acpPromptHandler(rawInput: unknown): Promise<{ turnId: string; msgId: string | null } | { error: { errorKind: AcpErrorKind; message: string } }> {
  try {
    const input = unwrapInput<{ threadId: string; blocks: AcpPromptInputBlock[] }>(rawInput);
    const threadId = requireThreadId(input?.threadId);
    if (!Array.isArray(input?.blocks)) {
      throw new AcpServiceError('unknown', 'blocks is required');
    }
    // info 仅接受 text 与图片路径引用；未知块显式拒绝
    if (
      input.blocks.some(
        (b) =>
          !b ||
          (b.type !== 'text' &&
            !(b.type === 'image' && typeof (b as AcpPromptImageInput).path === 'string')),
      )
    ) {
      throw new AcpServiceError('invalid_params', '仅支持文本与图片消息');
    }
    // info 读取线程绑定：cwd 用于图片路径解析，cliId 用于用户消息落库
    let binding: import('../../../../../shared/types/codeCliAcp').CodeCliAcpBinding | null = null;
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { readIdeAcpBinding } = require('../ideAsync/chatRpc') as typeof import('../ideAsync/chatRpc');
      binding = readIdeAcpBinding(threadId);
    } catch {
      binding = null;
    }
    const cwd = binding?.cwd || process.cwd();
    // info 上一轮结束后到达的后台结果：并入文本块（不启动隐形轮），并落可见卡片
    const mergedResults = takeDeferredResultsForAcp(threadId);
    const textBlocks = input.blocks.filter(
      (b): b is { type: 'text'; text: string } => b.type === 'text',
    );
    const imageBlocks = input.blocks.filter(
      (b): b is AcpPromptImageInput => b.type === 'image',
    );
    // info 合并实现见 acpDeferredPromptCore（去空/去重，结果前置）
    const dispatchBlocks: AcpPromptBlock[] = [
      ...mergeAcpDeferredPromptBlocks(
        textBlocks,
        mergedResults.map((item) => item.text),
      ),
      ...imageBlocks.map((block) => toAcpImageBlock(block, cwd)),
    ];
    // info 用户消息先行落库（图片以 @path 形式保留在文本历史中）
    const text = input.blocks
      .map((b) => (b.type === 'text' ? b.text : `@${b.path}`))
      .join('\n');
    let msgId: string | null = null;
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { appendIdeAcpUserMessage } = require('../ideAsync/chatRpc') as typeof import('../ideAsync/chatRpc');
      if (binding && text.trim()) {
        msgId = appendIdeAcpUserMessage(threadId, text, binding.cliId);
      }
    } catch {
      // info 存储层不可用（测试环境）：跳过落库
    }
    const turnId = `turn-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    // info 后台开回合：不再阻塞等待 stopReason（参考项目 sendMessage 即返语义）；
    // info 回合产出（message_delta 流）与终结（turn_finished）均经事件流推送
    void (async () => {
      try {
        await getService().prompt(threadId, dispatchBlocks);
      } catch (error) {
        // info 发送兜底 ensure：无会话时回读持久化 binding 自动重建再发
        if (error instanceof AcpServiceError && error.errorKind === 'unknown' && /no acp session/.test(error.message)) {
          try {
            // eslint-disable-next-line @typescript-eslint/no-require-imports
            const { readIdeAcpBinding } = require('../ideAsync/chatRpc') as typeof import('../ideAsync/chatRpc');
            const persisted = readIdeAcpBinding(threadId);
            if (persisted) {
              await getService().ensureSession(threadId, persisted.cliId);
              await getService().prompt(threadId, dispatchBlocks);
              return;
            }
          } catch {
            // info 兜底重建仍失败：落入下方统一提示
          }
        }
        // info 回合未发出：合并的后台结果送回暂存，下一轮重试（可见卡片已按 jobId 去重）
        restoreDeferredResultsForAcp(threadId, mergedResults);
        // info 后台回合失败：service.sendPromptInternal 已推 turn_finished（含 error），
        // info 此处仅记录日志（无 HTTP 通道可回传）
        // eslint-disable-next-line no-console
        console.warn(`[codeCliAcp] background prompt failed (${threadId}):`, error instanceof Error ? error.message : error);
      }
    })();
    return { turnId, msgId };
  } catch (error) {
    return toErrorResponse(error);
  }
}

// info 中断当前回合（3s 未终结升级 kill 由 service 处理）
export async function acpStopHandler(rawInput: unknown): Promise<{ ok: true } | { error: { errorKind: AcpErrorKind; message: string } }> {
  try {
    const { threadId } = unwrapInput<{ threadId: string }>(rawInput);
    getService().stopTurn(requireThreadId(threadId));
    return { ok: true };
  } catch (error) {
    return toErrorResponse(error);
  }
}

// info elicitation 应答（update=同步当前值；accept/decline/cancel=提交动作）
export async function acpElicitationHandler(rawInput: unknown): Promise<{ ok: boolean } | { error: { errorKind: AcpErrorKind; message: string } }> {
  try {
    const input = unwrapInput<{
      threadId: string;
      requestId: string;
      action: 'update' | 'accept' | 'decline' | 'cancel';
      values?: Record<string, AcpElicitationValue>;
    }>(rawInput);
    const threadId = requireThreadId(input?.threadId);
    if (typeof input?.requestId !== 'string' || input.requestId.length === 0) {
      throw new AcpServiceError('invalid_params', 'requestId is required');
    }
    if (input.action === 'update') {
      const ok = getService().updateElicitationValues(threadId, input.requestId, input.values ?? {});
      return { ok };
    }
    if (input.action !== 'accept' && input.action !== 'decline' && input.action !== 'cancel') {
      throw new AcpServiceError('invalid_params', 'action is invalid');
    }
    const ok = getService().respondElicitation(threadId, input.requestId, input.action, input.values);
    return { ok };
  } catch (error) {
    return toErrorResponse(error);
  }
}

// info 权限应答
export async function acpPermissionConfirmHandler(rawInput: unknown): Promise<{ ok: boolean } | { error: { errorKind: AcpErrorKind; message: string } }> {
  try {
    const input = unwrapInput<{ threadId: string; toolCallId: string; optionId: string; epoch: number }>(rawInput);
    const threadId = requireThreadId(input?.threadId);
    getService().answerPermission(threadId, input.toolCallId, input.optionId, input.epoch);
    return { ok: true };
  } catch (error) {
    return toErrorResponse(error);
  }
}

// info 拉取挂起权限列表（切回会话恢复卡片）
export async function acpPermissionListHandler(rawInput: unknown): Promise<{ list: PendingPermission[] } | { error: { errorKind: AcpErrorKind; message: string } }> {
  try {
    const { threadId } = unwrapInput<{ threadId: string }>(rawInput);
    return { list: getService().listPendingPermissions(requireThreadId(threadId)) };
  } catch (error) {
    return toErrorResponse(error);
  }
}

// info 配置设置（模型/模式/YOLO 开关）
export async function acpConfigSetHandler(rawInput: unknown): Promise<{ ok: true } | { error: { errorKind: AcpErrorKind; message: string } }> {
  try {
    const input = unwrapInput<{ threadId: string; model?: string; mode?: string; yoloAutoAnswer?: boolean; configId?: string; value?: string }>(rawInput);
    const threadId = requireThreadId(input?.threadId);
    await getService().setConfig(threadId, {
      model: input?.model,
      mode: input?.mode,
      yoloAutoAnswer: input?.yoloAutoAnswer,
      configId: input?.configId,
      value: input?.value,
    });
    return { ok: true };
  } catch (error) {
    return toErrorResponse(error);
  }
}

// info 队列管理（edit/remove/clear 分派）
export async function acpQueueManageHandler(rawInput: unknown): Promise<{ items: { id: string; text: string }[] } | { error: { errorKind: AcpErrorKind; message: string } }> {
  try {
    const input = unwrapInput<{ threadId: string; op: 'edit' | 'remove' | 'clear'; queueId?: string; text?: string }>(rawInput);
    const threadId = requireThreadId(input?.threadId);
    const service = getService();
    if (input?.op === 'edit' && input.queueId) {
      service.queueEdit(threadId, input.queueId, input.text ?? '');
    } else if (input?.op === 'remove' && input.queueId) {
      service.queueRemove(threadId, input.queueId);
    } else if (input?.op === 'clear') {
      service.queueClear(threadId);
    }
    return { items: service.getQueue(threadId) };
  } catch (error) {
    return toErrorResponse(error);
  }
}

// info 手动唤醒
export async function acpWakeHandler(rawInput: unknown): Promise<{ ok: true } | { error: { errorKind: AcpErrorKind; message: string } }> {
  try {
    const { threadId } = unwrapInput<{ threadId: string }>(rawInput);
    await getService().wake(requireThreadId(threadId));
    return { ok: true };
  } catch (error) {
    return toErrorResponse(error);
  }
}

// info 会话列举（T20）
export async function acpListHandler(rawInput: unknown): Promise<{ result?: unknown } | { error: { errorKind: AcpErrorKind; message: string } }> {
  try {
    const { threadId } = unwrapInput<{ threadId: string }>(rawInput);
    const result = await getService().listSessions(requireThreadId(threadId));
    return { result };
  } catch (error) {
    return toErrorResponse(error);
  }
}

// info C3：握手能力缓存读取（渲染层连接前渲染能力来源）
export async function acpHandshakeCatalogHandler(
  _rawInput: unknown,
): Promise<{ catalog: Record<string, unknown> } | { error: { errorKind: AcpErrorKind; message: string } }> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { AcpHandshakeCatalogStore } = require('../../store/ai/acpHandshakeCatalog') as typeof import('../../store/ai/acpHandshakeCatalog');
    const catalog = await AcpHandshakeCatalogStore.getCatalog();
    return { catalog };
  } catch (error) {
    return toErrorResponse(error);
  }
}

// info 扩展请求（T20）
export async function acpExtHandler(rawInput: unknown): Promise<{ result?: unknown } | { error: { errorKind: AcpErrorKind; message: string } }> {
  try {
    const input = unwrapInput<{ threadId: string; method: string; params?: unknown }>(rawInput);
    if (!input?.method) {
      throw new AcpServiceError('unknown', 'method is required');
    }
    const result = await getService().extRequest(requireThreadId(input.threadId), input.method, input.params);
    return { result };
  } catch (error) {
    return toErrorResponse(error);
  }
}

// info 分叉会话（T19）
export async function acpForkHandler(rawInput: unknown): Promise<{ acpSessionId?: string } | { error: { errorKind: AcpErrorKind; message: string } }> {
  try {
    const { threadId } = unwrapInput<{ threadId: string }>(rawInput);
    const result = await getService().forkSession(requireThreadId(threadId));
    return { acpSessionId: result.acpSessionId };
  } catch (error) {
    return toErrorResponse(error);
  }
}

// info 认证（T14/T29）
export async function acpAuthenticateHandler(rawInput: unknown): Promise<{ ok: true } | { error: { errorKind: AcpErrorKind; message: string } }> {
  try {
    const { threadId, methodId } = unwrapInput<{ threadId: string; methodId: string }>(rawInput);
    if (!methodId) {
      throw new AcpServiceError('unknown', 'methodId is required');
    }
    await getService().authenticate(requireThreadId(threadId), methodId);
    return { ok: true };
  } catch (error) {
    return toErrorResponse(error);
  }
}

// info 运行时重启（T30）
export async function acpRestartHandler(rawInput: unknown): Promise<{ ok: true } | { error: { errorKind: AcpErrorKind; message: string } }> {
  try {
    const { threadId } = unwrapInput<{ threadId: string }>(rawInput);
    await getService().restart(requireThreadId(threadId));
    return { ok: true };
  } catch (error) {
    return toErrorResponse(error);
  }
}

// info 关闭会话（killOnDrop）
export async function acpCloseHandler(rawInput: unknown): Promise<{ ok: true } | { error: { errorKind: AcpErrorKind; message: string } }> {
  try {
    const input = unwrapInput<{ threadId: string }>(rawInput);
    const threadId = requireThreadId(input?.threadId);
    // info 先取消 MCP 启动窗口：窗口外迟到的连接在落定后立即关闭，不留孤儿
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { cancelAcpMcpStartup } = require('../../../aiRuntime/mcp/acpMcpStartup') as typeof import('../../../aiRuntime/mcp/acpMcpStartup');
      cancelAcpMcpStartup(threadId);
    } catch {
      // info MCP 启动窗口不可用时无需清理
    }
    await getService().closeSession(threadId);
    // info 终端域路由标记随会话关闭解除（防进程级粘滞抑制后续 binding 持久化）
    unmarkTerminalRoutedThread(threadId);
    // info T20：关闭会话解除线程绑定（会话锁定语义 = 删除会话才解绑）
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { clearIdeAcpBinding } = require('../ideAsync/chatRpc') as typeof import('../ideAsync/chatRpc');
      clearIdeAcpBinding(threadId);
    } catch {
      // info 存储层不可用（测试环境）：跳过绑定清理
    }
    return { ok: true };
  } catch (error) {
    return toErrorResponse(error);
  }
}

// info /session delete：关闭 ACP 会话并清空线程内容，线程保留为懒后继（不创建空壳会话）
export async function acpDeleteSessionHandler(rawInput: unknown): Promise<
  { ok: true; deleted: boolean } | { error: { errorKind: AcpErrorKind; message: string } }
> {
  try {
    const input = unwrapInput<{ threadId: string }>(rawInput);
    const threadId = requireThreadId(input?.threadId);
    // info 先取消 MCP 启动窗口（迟到连接关闭，不留孤儿）
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { cancelAcpMcpStartup } = require('../../../aiRuntime/mcp/acpMcpStartup') as typeof import('../../../aiRuntime/mcp/acpMcpStartup');
      cancelAcpMcpStartup(threadId);
    } catch {
      // info MCP 启动窗口不可用时无需清理
    }
    // info 删除 ACP 会话（幂等；无会话也成功，不创建后继）
    await getService().deleteSession(threadId);
    unmarkTerminalRoutedThread(threadId);
    // info 清空线程内容并保留懒后继：无内容时侧栏不展示，下一条消息落库后再出现
    let deleted = false;
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { resetIdeAcpThreadAfterDelete } = require('../ideAsync/chatRpc') as typeof import('../ideAsync/chatRpc');
      deleted = (await resetIdeAcpThreadAfterDelete(threadId)).deleted;
    } catch {
      // info 存储层不可用（测试环境）：仅完成 ACP 层删除
    }
    return { ok: true, deleted };
  } catch (error) {
    return toErrorResponse(error);
  }
}

// info ACP 开关设置（写 BinaryPreferenceStore）
export async function acpSetEnabledHandler(rawInput: unknown): Promise<{ ok: true } | { error: { errorKind: AcpErrorKind; message: string } }> {
  try {
    const input = unwrapInput<{ cliId: CodeCli; enabled: boolean }>(rawInput);
    if (!input?.cliId) {
      throw new AcpServiceError('unknown', 'cliId is required');
    }
    requireAcpFirstBatchCli(input.cliId);
    // info 开启 ACP 前检查 adapter，缺失补装；失败不置开启态
    if (input.enabled === true && hasAcpAdapter(input.cliId)) {
      const adapter = await ensureAcpAdapter(input.cliId);
      if (!adapter.ok) {
        throw new AcpServiceError(
          'not_installed',
          adapter.message ?? `ACP adapter 安装失败：${input.cliId}`,
        );
      }
    }
    // info 延迟 require store（避免测试环境 SQLite 依赖链）
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { BinaryPreferenceStore } = require('../../store/ai/binaryPreference') as typeof import('../../store/ai/binaryPreference');
    await BinaryPreferenceStore.setAcpEnabled(input.cliId, input.enabled === true);
    return { ok: true };
  } catch (error) {
    return toErrorResponse(error);
  }
}

// info ACP adapter 状态查询（渲染层设置卡/菜单门控数据源）
export async function acpAdapterStatusHandler(rawInput: unknown): Promise<
  { state: import('../../../../../shared/types/codeCli').CodeCliAcpAdapterState } | { error: { errorKind: AcpErrorKind; message: string } }
> {
  try {
    const input = unwrapInput<{ cliId: string }>(rawInput);
    if (!input?.cliId) {
      throw new AcpServiceError('unknown', 'cliId is required');
    }
    return { state: await getAcpAdapterState(input.cliId) };
  } catch (error) {
    return toErrorResponse(error);
  }
}

// info 手动安装/修复 ACP adapter（设置卡重试入口）
export async function acpAdapterInstallHandler(rawInput: unknown): Promise<
  { ok: boolean; state: import('../../../../../shared/types/codeCli').CodeCliAcpAdapterState; message?: string } | { error: { errorKind: AcpErrorKind; message: string } }
> {
  try {
    const input = unwrapInput<{ cliId: string }>(rawInput);
    if (!input?.cliId) {
      throw new AcpServiceError('unknown', 'cliId is required');
    }
    requireAcpFirstBatchCli(input.cliId);
    const result = await ensureAcpAdapter(input.cliId);
    return { ok: result.ok, state: result.state, ...(result.message ? { message: result.message } : {}) };
  } catch (error) {
    return toErrorResponse(error);
  }
}

// info 状态快照（T24：渲染层重载重建 state-snapshot；无会话快照为 null）
export async function acpStateHandler(rawInput: unknown): Promise<{
  snapshot: {
    state: string;
    gen: number;
    turnActive: boolean;
    lastEventAt: number;
    turnStartedAt: number;
    turnIdleTimeoutMs: number;
    queue: { id: string; text: string }[];
    pendingPermissions: PendingPermission[];
    pendingElicitations: PendingElicitation[];
    usage?: {
      used?: number;
      total?: number;
      inputTokens: number;
      outputTokens: number;
      cacheReadTokens: number;
      cacheWriteTokens: number;
      costAmount?: number;
      costCurrency?: string;
    } | null;
  } | null;
} | { error: { errorKind: AcpErrorKind; message: string } }> {
  try {
    const { threadId } = unwrapInput<{ threadId: string }>(rawInput);
    return { snapshot: getService().getSnapshot(requireThreadId(threadId)) };
  } catch (error) {
    return toErrorResponse(error);
  }
}

/**
 * 供对账层查询线程 ACP 运行态（无会话或服务未初始化返回 null，不抛错）
 * info 查询语义：仅读内存快照，不触发服务单例创建（与 acpStateHandler 的服务按需初始化区分）
 */
export function getAcpRuntimeSnapshotForThread(threadId: string): {
  turnActive: boolean;
  queue: { id: string; text: string }[];
  pendingPermissions: PendingPermission[];
  pendingElicitations: PendingElicitation[];
} | null {
  try {
    if (!serviceInstance) {
      return null;
    }
    const snapshot = serviceInstance.getSnapshot(threadId);
    if (!snapshot) {
      return null;
    }
    return {
      turnActive: snapshot.turnActive,
      queue: snapshot.queue,
      pendingPermissions: snapshot.pendingPermissions,
      pendingElicitations: snapshot.pendingElicitations,
    };
  } catch {
    // info 服务异常（测试环境/进程退出）：按无会话处理
    return null;
  }
}

// info dispose（应用退出钩子调用）
export async function acpDisposeHandler(): Promise<{ ok: true }> {
  if (serviceInstance) {
    await serviceInstance.dispose();
    serviceInstance = null;
  }
  // info 应用退出前刷新进程登记缓存（子进程注销后的最终状态落盘）
  if (processRegistry?.flush) {
    try {
      await processRegistry.flush();
    } catch {
      // info 刷盘失败不阻塞退出
    }
  }
  return { ok: true };
}

// info 供测试注入 service（覆盖单例）
export function setAcpServiceForTest(service: CodeCliAcpService | null): void {
  serviceInstance = service;
}

// info 供测试探针：合成 spawn 规格（覆盖安装态分支 envMode 产出断言）
export function getSpawnSpecForTest(cliId: CodeCli): Promise<CliSpawnSpec> {
  return getSpawnSpecInternal(cliId);
}

// info 终端域 ACP：确保会话（复用 yuna threadId 作为 ACP 会话键；不写渲染层可见 binding）
export async function acpEnsureTerminalSession(
  threadId: string,
  cliId: CodeCli,
  cwd?: string,
): Promise<AcpSessionInit> {
  requireAcpFirstBatchCli(cliId);
  await ensureAcpAdapterReady(cliId);
  const checkedThreadId = requireThreadId(threadId);
  // info 显式 cwd 必须存在（非法直接拒绝，防 CLI 工具链整体错位）；缺省由 spawn 规格兜底
  let resolvedCwd: string | undefined;
  if (typeof cwd === 'string' && cwd.length > 0) {
    if (!existsSync(cwd)) {
      throw new AcpServiceError('unknown', `工作目录不存在: ${cwd}`);
    }
    resolvedCwd = cwd;
  }
  markTerminalRoutedThread(checkedThreadId);
  const init = await getService().ensureSession(checkedThreadId, cliId, resolvedCwd);
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const jobs = require('../../../aiRuntime/ide/chat/ideAsyncJobs') as typeof import('../../../aiRuntime/ide/chat/ideAsyncJobs');
    jobs.setAutonomousTurnDeferral(checkedThreadId, true);
  } catch {
    // info 投递层不可用：跳过标记
  }
  return init;
}

// info 终端域 ACP：开回合（promise 随回合终结收敛；终态经 turn_finished 事件承载）
export function acpPromptTerminal(threadId: string, text: string): Promise<void> {
  const service = getService();
  const checkedThreadId = requireThreadId(threadId);
  // info 会话缺失属启动阶段失败：上抛给路由层显式报错（不静默等待）
  if (!service.getSnapshot(checkedThreadId)) {
    return Promise.reject(new AcpServiceError('unknown', 'no acp session'));
  }
  // info 终端域同样合并上一轮暂存后台结果（外部宿主不开隐形轮）
  const mergedResults = takeDeferredResultsForAcp(checkedThreadId);
  const blocks = mergeAcpDeferredPromptBlocks(
    [{ type: 'text', text }],
    mergedResults.map((item) => item.text),
  );
  return service
    .prompt(checkedThreadId, blocks)
    .then(() => undefined)
    .catch((error: unknown) => {
      restoreDeferredResultsForAcp(checkedThreadId, mergedResults);
      throw error;
    });
}

// info 终端域 ACP：停止回合（cancel + 3s 升级 kill 由 service 处理）
export function acpStopTerminal(threadId: string): void {
  getService().stopTurn(threadId);
}

// info 终端域 ACP：关闭会话（线程删除等联动；kill 进程 + 解除路由标记）
export async function acpCloseTerminal(threadId: string): Promise<void> {
  unmarkTerminalRoutedThread(threadId);
  await getService().closeSession(threadId);
}

// info 终端域 ACP：权限应答（epoch 校验由权限路由器完成）
export function acpAnswerTerminalPermission(
  threadId: string,
  toolCallId: string,
  optionId: string,
  epoch: number,
): boolean {
  return getService().answerPermission(threadId, toolCallId, optionId, epoch);
}
