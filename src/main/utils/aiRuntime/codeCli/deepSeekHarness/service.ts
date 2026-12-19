// info DeepSeek Harness（DSH）托管服务：spawn dsh web + gateway/direct 双模式 + 幂等 start/stop
// info stdout URL 解析（含 token 形态）+ 303 token 交换就绪检查、Windows taskkill /T 停止、5s 状态轮询由渲染层驱动

import { spawn, execFile } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { Mutex } from 'async-mutex';
import type {
  DeepSeekHarnessPermissionMode,
  DeepSeekHarnessStartInput,
  DeepSeekHarnessStatus,
  DeepSeekHarnessStatusResult,
} from '../../../../../shared/types/codeCli';
import {
  DEFAULT_DEEPSEEK_HARNESS_SETTINGS,
  normalizeDeepSeekHarnessSettings,
} from '../../../../../shared/types/codeCli';
import {
  getMiseShimsDir,
  getMiseBinDir,
  getBinaryExecutionEnv,
  ensureMiseShimHost,
} from '../../../binary/binaryEnv';
import { probeSystemExecutable } from '../systemProbe';
import { getShellEnv } from '../../../shellEnv';
import { broadcastManagedToolStatus } from '../../../nodeServer/utils/managedToolStatusBroadcast';
import { aiLogger } from '../../../logger';
import { getApiKey } from '../../../openclaw/utils/secure-storage';
import { getProviderApiKeyFromOpenClaw } from '../../../openclaw/utils/openclaw-auth';
import { getProviderService } from '../../../openclaw/services/providers/provider-service';
import type { ProviderAccount } from '../../../openclaw/shared/providers/types';
import { formatGatewayModelId } from '../../../../../shared/utils/apiGateway';
import { isGatewayProtocolCompatibleWithCli } from '../../../../../shared/ide/codeCliGatewayProtocols';
import { resolveConfiguredGatewayRuntime } from '../../gateway/localGateway/localGatewayConfiguredRuntime';
import { redactSecretsInMessage } from '../redact';
import {
  createDeepSeekHarnessDirectIdentity,
  resolveDeepSeekHarnessEndpoint,
  rollbackDeepSeekHarnessConfig,
  writeDeepSeekHarnessConfig,
  type DeepSeekHarnessConfigReceipt,
  type DeepSeekHarnessProjection,
} from './config';

const execFileAsync = promisify(execFile);

const START_TIMEOUT_MS = 30_000;
const GRACEFUL_STOP_TIMEOUT_MS = 3000;
const FORCE_STOP_TIMEOUT_MS = 1000;
const OUTPUT_CAPTURE_LIMIT = 32 * 1024;
const DIAGNOSTIC_LIMIT = 2000;
const NO_KEY_PLACEHOLDER = 'no-key-required';
const GATEWAY_ROUTE = 'yuan-codemate-gateway';
const GATEWAY_CREDENTIAL_REF = 'YUAN_CODEMATE_GATEWAY_API_KEY';
const MANAGED_CREDENTIAL_ENV =
  /^YUAN_CODEMATE_(?:[A-F0-9]{12}|GATEWAY)_API_KEY$/i;

function deepSeekHarnessConfigDir(): string {
  return join(homedir(), '.dsh');
}

// info 判断是否为 OAuth 账户（OAuth 无 API Key 可注入 CLI，须走本地网关转发）
function isOAuthAccount(account: ProviderAccount): boolean {
  return (
    account.authMode === 'oauth_device' || account.authMode === 'oauth_browser'
  );
}

// info 剥离模型目录 id 的 provider 前缀（"anthropic/claude-sonnet-4-5" → "claude-sonnet-4-5"）
function stripModelProviderPrefix(modelId: string, providerId: string): string {
  const prefix = `${providerId}/`;
  return modelId.startsWith(prefix) ? modelId.slice(prefix.length) : modelId;
}

// info 解析唯一模型 id（provider/model 格式，缺分隔符即拒绝）
function parseUniqueModelId(uniqueModelId: string): {
  providerId: string;
  modelId: string;
} {
  const slashIndex = uniqueModelId.indexOf('/');
  if (slashIndex <= 0 || slashIndex === uniqueModelId.length - 1) {
    throw new Error(`无效的模型 id：${uniqueModelId}`);
  }
  return {
    providerId: uniqueModelId.slice(0, slashIndex),
    modelId: uniqueModelId.slice(slashIndex + 1),
  };
}

// info 网关地址归一化（0.0.0.0 → 127.0.0.1、:: → ::1 本机回环可达，IPv6 加方括号）
function gatewayOriginFromBaseUrl(baseUrl: string): string {
  const parsed = new URL(baseUrl);
  const host = parsed.hostname;
  const reachableHost =
    host === '0.0.0.0' ? '127.0.0.1' : host === '::' ? '::1' : host;
  const formattedHost = reachableHost.includes(':')
    ? `[${reachableHost}]`
    : reachableHost;
  const port = parsed.port || '80';
  return `${parsed.protocol}//${formattedHost}:${port}`;
}

// info 解析网关运行时（懒加载避免循环依赖，与 runtime.ts 同口径）
async function resolveApiGatewayRuntimeLazy(): Promise<{
  baseUrl: string;
  apiKey: string;
} | null> {
  try {
    const { resolveApiGatewayRuntime } =
      await import('../../gateway/runtimeResolver');
    return await resolveApiGatewayRuntime();
  } catch {
    return null;
  }
}

interface DeepSeekHarnessRuntime {
  path: string;
  // info 二进制来源：managed（mise shim）| system（系统 PATH 安装），决定 spawn 环境基底
  source: 'managed' | 'system';
}

// info 模块级单例状态（yuan 无生命周期容器，采用模块单例 + Mutex 串行化）
const operationMutex = new Mutex();
let currentStatus: DeepSeekHarnessStatus = 'stopped';
let currentUrl: string | undefined;
let childProcess: ChildProcess | null = null;
let stoppingChild: ChildProcess | null = null;
let runningPermissionMode: DeepSeekHarnessPermissionMode | undefined;
const startupAbortControllers = new Set<AbortController>();

// info 应用退出兜底：托管进程不残留（同步尽力终止，异常静默）
process.once('exit', () => {
  const pid = childProcess?.pid;
  if (!pid) return;
  try {
    process.kill(pid, 'SIGTERM');
  } catch {
    // 进程已退出，忽略
  }
});

/**
 * 查询 DSH 当前运行状态（渲染层 5s 轮询调用）
 */
export function getDeepSeekHarnessStatus(): DeepSeekHarnessStatusResult {
  return { status: currentStatus, ...(currentUrl ? { url: currentUrl } : {}) };
}

/**
 * 状态跃迁唯一入口：更新模块状态并广播到渲染层。
 * 相同状态不重复广播（避免无意义刷新）；URL 变化时始终广播（运行态地址需即时可见）。
 */
function setStatus(
  status: DeepSeekHarnessStatus,
  url?: string,
): void {
  const statusChanged = currentStatus !== status;
  const urlChanged = currentUrl !== url;
  currentStatus = status;
  currentUrl = url;
  if (!statusChanged && !urlChanged) return;
  broadcastManagedToolStatus('deepseek-harness', {
    status,
    ...(url ? { url } : {}),
  });
}

/**
 * 停止托管 DSH 进程（取消进行中的启动，串行等待停止完成）
 */
export async function stopDeepSeekHarness(): Promise<void> {
  for (const startup of startupAbortControllers) startup.abort();
  await operationMutex.runExclusive(async () => {
    await stopOwnedProcessLocked();
    setStatus('stopped', undefined);
    runningPermissionMode = undefined;
  });
}

/**
 * 启动托管 DSH Web 服务（幂等：running 且权限模式相同则仅同步配置后返回现有 URL）
 */
export async function startDeepSeekHarness(
  input: DeepSeekHarnessStartInput,
): Promise<
  { success: true; url: string } | { success: false; message: string }
> {
  // info 归一化可选设置，保证 permissionMode/agentPreset 有确定值
  const settings = normalizeDeepSeekHarnessSettings({
    agentPreset: input.agentPreset,
    permissionMode: input.permissionMode,
  });
  const effectiveInput: DeepSeekHarnessStartInput = {
    ...input,
    agentPreset: settings.agentPreset,
    permissionMode: settings.permissionMode,
  };

  const startupAbortController = new AbortController();
  startupAbortControllers.add(startupAbortController);
  try {
    return await operationMutex.runExclusive(async () => {
      if (startupAbortController.signal.aborted) {
        return { success: false, message: 'DeepSeek Harness 启动已取消' };
      }
      // info 幂等分支：已 running 且权限模式一致，仅同步配置
      if (
        childProcess &&
        currentStatus === 'running' &&
        currentUrl &&
        runningPermissionMode === settings.permissionMode
      ) {
        const running = childProcess;
        try {
          const { receipt } = await syncConfig(effectiveInput);
          if (
            startupAbortController.signal.aborted ||
            childProcess !== running ||
            currentStatus !== 'running' ||
            !currentUrl
          ) {
            await rollbackLaunchConfig(receipt);
            throw new Error(
              startupAbortController.signal.aborted
                ? 'DeepSeek Harness 启动已取消'
                : 'DeepSeek Harness 更新配置期间退出',
            );
          }
          return { success: true, url: currentUrl };
        } catch (error) {
          const message =
            error instanceof Error
              ? error.message
              : 'DeepSeek Harness 配置更新失败';
          return { success: false, message: sanitizeDiagnostic(message) };
        }
      }
      // info 状态不匹配：先停止既有进程再重新启动
      if (childProcess) await stopOwnedProcessLocked();
      if (startupAbortController.signal.aborted) {
        return { success: false, message: 'DeepSeek Harness 启动已取消' };
      }

      let receipt: DeepSeekHarnessConfigReceipt | undefined;
      let runtime: DeepSeekHarnessRuntime | undefined;
      try {
        setStatus('starting', undefined);
        runtime = await resolveRuntime();
        if (startupAbortController.signal.aborted) {
          throw new Error('DeepSeek Harness 启动已取消');
        }
        const synced = await syncConfig(effectiveInput);
        const projection = synced.projection;
        receipt = synced.receipt;
        if (startupAbortController.signal.aborted) {
          throw new Error('DeepSeek Harness 启动已取消');
        }
        const readyUrl = await spawnAndWaitForReady(
          runtime,
          projection,
          settings.permissionMode,
          input.workspaceDir,
          startupAbortController.signal,
        );
        if (
          !childProcess ||
          childProcess.exitCode !== null ||
          childProcess.signalCode !== null
        ) {
          throw new Error('DeepSeek Harness 就绪后立即退出');
        }
        setStatus('running', readyUrl);
        runningPermissionMode = settings.permissionMode;
        return { success: true, url: readyUrl };
      } catch (error) {
        // info 终态先行：先置 error，防止失败清理期间子进程 exit 事件把状态抢发为 stopped
        setStatus('error', undefined);
        // info 非取消的启动失败记录 dsh 版本与失败原因（版本失败提示二进制问题，原因随日志排查）
        const aborted = startupAbortController.signal.aborted;
        const dshVersion =
          !aborted && runtime ? await readDshVersion(runtime.path) : undefined;
        if (!aborted) {
          logDeepSeekHarness(
            'warn',
            `DeepSeek Harness 启动失败${dshVersion ? `（dsh ${dshVersion}）` : ''}: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        }
        // info 失败清理：stop 失败不阻断返回，回滚失败仅留痕
        await stopOwnedProcessLocked().catch((stopError) => {
          logDeepSeekHarness(
            'warn',
            `DeepSeek Harness 启动失败后清理进程异常: ${getErrorMessage(stopError)}`,
          );
        });
        if (receipt) await rollbackLaunchConfig(receipt);
        const message =
          error instanceof Error ? error.message : 'DeepSeek Harness 启动失败';
        return { success: false, message: sanitizeDiagnostic(message) };
      }
    });
  } finally {
    startupAbortControllers.delete(startupAbortController);
  }
}

// info 启动失败/取消时回滚配置（磁盘已被他方修改则跳过，均留痕便于排查）
async function rollbackLaunchConfig(
  receipt: DeepSeekHarnessConfigReceipt,
): Promise<void> {
  try {
    const rolledBack = await rollbackDeepSeekHarnessConfig(receipt);
    if (!rolledBack) {
      logDeepSeekHarness(
        'warn',
        '跳过配置回滚：磁盘内容已被并发修改',
      );
    }
  } catch (error) {
    logDeepSeekHarness(
      'warn',
      `配置回滚失败: ${getErrorMessage(error)}`,
    );
  }
}

// info 定位 dsh 二进制：mise shim 优先，其次系统 PATH 安装
// info 系统安装返回 system 来源：spawn 环境基底需合并 login-shell env
// info （GUI 进程 env 常缺用户 shell 目录，避免「探测得到、运行失败」）
async function resolveRuntime(): Promise<DeepSeekHarnessRuntime> {
  const shimPath = join(
    getMiseShimsDir(),
    process.platform === 'win32' ? 'dsh.exe' : 'dsh',
  );
  if (existsSync(shimPath)) return { path: shimPath, source: 'managed' };
  const systemPath = await probeSystemExecutable('dsh');
  if (systemPath) return { path: systemPath, source: 'system' };
  throw new Error('DeepSeek Harness 未安装');
}

// info 写盘配置（先解析投影再事务写入 ~/.dsh/profiles/web/cordis.patch.yml + .credentials.yaml）
async function syncConfig(input: DeepSeekHarnessStartInput): Promise<{
  projection: DeepSeekHarnessProjection;
  receipt: DeepSeekHarnessConfigReceipt;
}> {
  const projection = await resolveProjection(input);
  const receipt = await writeDeepSeekHarnessConfig(
    deepSeekHarnessConfigDir(),
    projection,
  );
  return { projection, receipt };
}

// info 解析配置投影（gateway 走本地网关 /v1，direct 走供应商端点 + 独立身份）
async function resolveProjection(
  input: DeepSeekHarnessStartInput,
): Promise<DeepSeekHarnessProjection> {
  const { providerId, modelId } = parseUniqueModelId(input.uniqueModelId);
  const agentPreset =
    input.agentPreset ?? DEFAULT_DEEPSEEK_HARNESS_SETTINGS.agentPreset;

  if (input.mode === 'gateway') {
    // info 已配置网关：按网关 id + 裸模型解析连接，协议决定 DSH 的 api/baseURL
    if (input.gatewaySource === 'configured') {
      const configured = resolveConfiguredGatewayRuntime(
        input.gatewayId ?? '',
        input.gatewayModelId ?? '',
        {
          // info 锁定底层供应商（配置时选定的「模型 · 供应商」组合），锁定组合不存在按不可用处理
          lockedProviderId: input.gatewayModelProviderId?.trim() || null,
        },
      );
      if (!configured) {
        throw new Error('所选本地模型网关未运行或模型不可用，请先在设置中启动该网关');
      }
      if (!isGatewayProtocolCompatibleWithCli('deepseek-harness', configured.protocol)) {
        throw new Error('所选本地模型网关协议与 DeepSeek Harness 不兼容');
      }
      // info gemini 协议不在 DSH 支持范围（协议过滤已排除，此处类型收窄兜底）
      if (configured.providerProtocol === 'google-gemini') {
        throw new Error('DeepSeek Harness 不支持 gemini 协议网关');
      }
      return {
        route: GATEWAY_ROUTE,
        credentialRef: GATEWAY_CREDENTIAL_REF,
        credentialValue: configured.apiKey,
        displayName: configured.gatewayName,
        protocol: configured.providerProtocol,
        // info anthropic 由 DSH 自行追加 /v1/messages，其余协议追加 /v1
        baseUrl:
          configured.providerProtocol === 'anthropic-messages'
            ? configured.baseUrl
            : `${configured.baseUrl}/v1`,
        model: { id: configured.modelId },
        modelId: configured.modelId,
        agentPreset,
      };
    }
    const gateway = await resolveApiGatewayRuntimeLazy();
    if (!gateway) throw new Error('本地 API 网关不可用');
    return {
      route: GATEWAY_ROUTE,
      credentialRef: GATEWAY_CREDENTIAL_REF,
      credentialValue: gateway.apiKey,
      displayName: 'Yuan Platform Unified Gateway',
      protocol: 'openai-completions',
      baseUrl: `${gatewayOriginFromBaseUrl(gateway.baseUrl)}/v1`,
      model: { id: modelId },
      modelId: formatGatewayModelId(
        providerId,
        stripModelProviderPrefix(modelId, providerId),
      ),
      agentPreset,
    };
  }

  // info direct 模式：仅 api_key/local 账户可注入 CLI，OAuth 账户须走网关
  const providerService = getProviderService();
  if (!providerService) throw new Error('Provider 服务不可用');
  let account = await providerService.getAccount(providerId);
  if (!account) {
    const accounts = await providerService.listAccounts();
    account = accounts.find((item) => item.id === providerId) ?? null;
    if (!account) {
      const vendorMatches = accounts.filter(
        (item) => item.vendorId === providerId,
      );
      if (vendorMatches.length === 1) account = vendorMatches[0];
    }
  }
  if (!account) throw new Error(`未找到 Provider：${providerId}`);
  if (!account.enabled) throw new Error(`Provider ${providerId} 已禁用`);
  if (isOAuthAccount(account)) {
    throw new Error(
      `Provider ${providerId} 为 OAuth 登录，必须使用本地 API 网关`,
    );
  }
  const { protocol, baseUrl } = resolveDeepSeekHarnessEndpoint(
    account,
    providerId,
  );
  const { route, credentialRef } = createDeepSeekHarnessDirectIdentity(
    providerId,
    protocol,
  );
  // info 密钥读取：yuanx store 优先；空时回退 OpenClaw auth-profiles
  // info （种子账户的 key 由 gateway 托管在 auth-profiles，从未写入 yuanx store，
  // info 缺此回退会导致 direct 启动误报"未配置 API Key"，与 codeCli 通用路径语义一致）
  const apiKey =
    (await getApiKey(account.id)) ??
    (await getProviderApiKeyFromOpenClaw(account.id));
  if (!apiKey) throw new Error(`Provider ${providerId} 未配置 API Key`);
  return {
    route,
    credentialRef,
    credentialValue: apiKey,
    displayName: `Yuan Platform: ${account.label || account.id}`,
    protocol,
    baseUrl,
    model: { id: modelId },
    modelId: stripModelProviderPrefix(modelId, providerId),
    agentPreset,
  };
}

// info 拉起 dsh web 子进程（环境注入 + 受管凭据 env 清理 + 就绪等待）
// info workspaceDir：指定项目目录时作为启动 cwd（DSH Web 工作区），缺省回退系统临时目录
// info 系统安装场景需 await shell 环境，故为 async
async function spawnAndWaitForReady(
  runtime: DeepSeekHarnessRuntime,
  projection: DeepSeekHarnessProjection,
  permissionMode: DeepSeekHarnessPermissionMode,
  workspaceDir: string | undefined,
  signal: AbortSignal,
): Promise<string> {
  // info Windows shim 宿主自愈：shims 目录缺 mise.exe 时原生 shim 全部无法定位宿主，
  // info spawn 即退（program not found）；启动前幂等同步一次，修复历史残留的坏 shim
  ensureMiseShimHost();
  const env: NodeJS.ProcessEnv =
    runtime.source === 'system'
      ? // info 系统安装：基底用 login-shell 完整环境（GUI 进程 PATH 常缺用户 shell 目录，
        // info 否则探测期能定位、运行期 spawn 解析失败），再叠加进程 env（保留 DSH 所需系统变量）
        { ...(await getShellEnv()), ...process.env }
      : { ...process.env };
  // info 注入隔离 mise 环境：dsh 经 mise shim 启动，缺 MISE_* 时 shim 无法解析
  // info 托管版本（报 No version is set for shim: dsh），采用 launcher 的 mergedEnv 语义
  Object.assign(env, getBinaryExecutionEnv());
  env.DSH_HOME = deepSeekHarnessConfigDir();
  env.DSH_PERMISSION_MODE = permissionMode;
  // info PATH 前置 mise shims + mise bin：shim 解析真实二进制与 node runtime 依赖这些目录
  const shimsDir = getMiseShimsDir();
  const miseBinDir = getMiseBinDir();
  env.PATH = [shimsDir, miseBinDir, env.PATH ?? '']
    .filter(Boolean)
    .join(process.platform === 'win32' ? ';' : ':');
  // info 清理本应用注入的受管凭据 env，防止子进程继承旧密钥
  for (const name of Object.keys(env)) {
    if (MANAGED_CREDENTIAL_ENV.test(name)) delete env[name];
  }

  // info Windows 系统安装可能解析为 .cmd/.bat（npm 全局 shim），原生 spawn 直接 EINVAL，
  // info 经 cmd /c 包装启动；mise shim 为真 .exe 不走此分支
  const spawnCommand =
    process.platform === 'win32' && /\.(cmd|bat)$/i.test(runtime.path)
      ? process.env.ComSpec ?? 'cmd.exe'
      : runtime.path;
  const spawnArgs =
    spawnCommand === runtime.path
      ? [
          'web',
          '--host',
          '127.0.0.1',
          '--port',
          '0',
          // info 托管场景由应用内打开 URL，禁止 dsh 自行唤起系统默认浏览器
          '--no-open',
        ]
      : ['/d', '/s', '/c', runtime.path, 'web', '--host', '127.0.0.1', '--port', '0', '--no-open'];
  const spawned = spawn(spawnCommand, spawnArgs, {
    cwd: workspaceDir ?? tmpdir(),
    env,
    detached: process.platform !== 'win32',
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
    // info cmd /c 包装下任务终止依赖 taskkill /T 树杀（stopOwnedProcessLocked 已覆盖）
  });
  childProcess = spawned;
  const handleTermination = () => handleChildTermination(spawned);
  spawned.once('exit', handleTermination);
  spawned.once('close', handleTermination);
  spawned.on('error', (error: Error) => {
    if (childProcess === spawned && currentStatus === 'running') {
      setStatus('error', undefined);
      logDeepSeekHarness(
        'warn',
        `DeepSeek Harness 托管进程异常: ${sanitizeDiagnostic(error.message)}`,
      );
    }
    // 启动失败细节经 waitForReady 的 error 监听捕获，此处不重复上报
  });

  return waitForReady(spawned, projection.credentialValue, signal).catch(
    (error) => {
      throw error instanceof Error
        ? error
        : new Error('DeepSeek Harness 启动失败');
    },
  );
}

// info 子进程终止回调：running 期间意外退出标记 error，主动停止标记 stopped
// info stoppingChild 分支带 starting/running 守卫：失败启动的清理（已先置 error）
// info 不能被迟到的终止事件复活为 stopped
function handleChildTermination(terminated: ChildProcess): void {
  if (childProcess !== terminated) return;
  childProcess = null;
  runningPermissionMode = undefined;
  if (stoppingChild === terminated) {
    stoppingChild = null;
    if (currentStatus === 'starting' || currentStatus === 'running') {
      setStatus('stopped', undefined);
    }
    return;
  }
  if (currentStatus === 'starting' || currentStatus === 'running') {
    setStatus('error', undefined);
  }
}

// info 串行停止既有进程：优雅 SIGTERM/taskkill /T → 超时后强制 SIGKILL/taskkill /T /F
async function stopOwnedProcessLocked(): Promise<void> {
  const owned = childProcess;
  if (!owned) return;
  stoppingChild = owned;
  await terminateOwnedProcess(owned, false);
  if (await waitForTermination(owned, GRACEFUL_STOP_TIMEOUT_MS)) return;

  await terminateOwnedProcess(owned, true);
  if (!(await waitForTermination(owned, FORCE_STOP_TIMEOUT_MS))) {
    throw new Error('DeepSeek Harness 强制终止后仍未退出');
  }
}

// info 终止进程树：POSIX 负 pid 信号，Windows taskkill /T（含 /F 强制）
async function terminateOwnedProcess(
  owned: ChildProcess,
  force: boolean,
): Promise<void> {
  if (!owned.pid) return;
  if (process.platform === 'win32') {
    const args = ['/PID', String(owned.pid), '/T', ...(force ? ['/F'] : [])];
    await execFileAsync('taskkill', args, { windowsHide: true }).catch(
      (error) => {
        if (owned.exitCode !== null || owned.signalCode !== null) return;
        if (force) throw error;
        // 优雅停止失败由上层转强制停止
      },
    );
    return;
  }
  try {
    process.kill(-owned.pid, force ? 'SIGKILL' : 'SIGTERM');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
  }
}

// info 等待子进程退出（超时返回 false）
function waitForTermination(
  owned: ChildProcess,
  timeoutMs: number,
): Promise<boolean> {
  if (owned.exitCode !== null || owned.signalCode !== null)
    return Promise.resolve(true);
  return new Promise((resolve) => {
    const timeout = setTimeout(() => {
      owned.off('exit', onClosed);
      owned.off('close', onClosed);
      resolve(false);
    }, timeoutMs);
    const onClosed = () => {
      clearTimeout(timeout);
      owned.off('exit', onClosed);
      owned.off('close', onClosed);
      resolve(true);
    };
    owned.once('exit', onClosed);
    owned.once('close', onClosed);
  });
}

// info 截断输出缓冲（保留末尾，URL 在尾部输出）
function appendBounded(current: string, chunk: Buffer | string): string {
  return `${current}${chunk.toString()}`.slice(-OUTPUT_CAPTURE_LIMIT);
}

// info 脱敏诊断消息（字面密钥替换 + 模式脱敏 + 长度截断）
function sanitizeDiagnostic(value: string, secret?: string): string {
  const redactedLiteral =
    secret && secret !== NO_KEY_PLACEHOLDER
      ? value.split(secret).join('<redacted>')
      : value;
  return redactSecretsInMessage(redactedLiteral).slice(0, DIAGNOSTIC_LIMIT);
}

// info 主进程日志留痕（ai 日志文件），避免启动/清理失败静默丢失排障线索
function logDeepSeekHarness(
  level: 'warn' | 'info',
  message: string,
): void {
  if (level === 'warn') aiLogger.warn(`[DeepSeekHarness] ${message}`);
  else aiLogger.info(`[DeepSeekHarness] ${message}`);
}

// info 从异常中提取可展示的错误消息
function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// info 读取 dsh 版本首行（启动失败时随日志记录，辅助定位二进制损坏/版本不兼容）
// info 查询失败静默返回 undefined（诊断信息尽力而为，不阻断失败路径返回）
// info Windows .cmd/.bat shim 经 cmd /c 包装执行（原生 execFile 对 .cmd 抛 EINVAL）
function readDshVersion(binaryPath: string): Promise<string | undefined> {
  const isWindowsScript =
    process.platform === 'win32' && /\.(cmd|bat)$/i.test(binaryPath);
  const command = isWindowsScript
    ? process.env.ComSpec ?? 'cmd.exe'
    : binaryPath;
  const args = isWindowsScript
    ? ['/d', '/s', '/c', binaryPath, '--version']
    : ['--version'];
  return new Promise((resolve) => {
    execFile(
      command,
      args,
      { timeout: 3000, windowsHide: true },
      (error, stdout) => {
        if (error) return resolve(undefined);
        resolve(stdout.split('\n', 1)[0]?.trim().slice(0, 80) || undefined);
      },
    );
  });
}

// info 解析就绪 URL（dsh web 首行输出，含端口合法性校验）
// info DSH 0.2.0 输出形如 dsh web: http://127.0.0.1:PORT/?token=<43位base64url>（token 无条件附加，
// info 同行可能追加 " (LAN: ...)"，绑定 0.0.0.0 时才有），也兼容无 token 的旧格式
function parseReadyUrl(output: string): string | undefined {
  const match =
    /^dsh web: (http:\/\/127\.0\.0\.1:(\d{1,5})\/?\S*)(?:\s|$)/m.exec(
      output,
    );
  if (!match) return undefined;
  const port = Number(match[2]);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return undefined;
  try {
    const parsed = new URL(match[1]);
    if (
      parsed.protocol !== 'http:' ||
      parsed.hostname !== '127.0.0.1' ||
      (parsed.pathname !== '/' && parsed.pathname !== '')
    ) {
      return undefined;
    }
    // info 查询参数仅允许 token 一个（防注入畸形 URL）；token 缺省兼容旧版 dsh
    const params = [...parsed.searchParams];
    if (params.length > 1 || (params.length === 1 && params[0][0] !== 'token'))
      return undefined;
    return parsed.toString().replace(/\/$/, '');
  } catch {
    return undefined;
  }
}

// info HTTP 健康检查：Web UI 根路径返回 200 视为就绪
// info DSH ≥ 0.1.7-rc.2：带 token 的 URL 根请求返回 303 并以相对 Location（"./"）交换 token，
// info RFC 9110 允许相对 Location，按 URL 解析比较而非逐字比较
async function assertWebReady(readyUrl: string): Promise<void> {
  const target = new URL(readyUrl);
  const response = await fetch(target.toString(), {
    redirect: 'manual',
    signal: AbortSignal.timeout(5000),
  });
  await response.body?.cancel();
  // info token 交换成功：303 且 Location 解析后落在根路径
  const hasToken = target.searchParams.has('token');
  const exchangedToken =
    hasToken &&
    response.status === 303 &&
    resolvesToRoot(response.headers.get('location'), target);
  if (response.status !== 200 && !exchangedToken) {
    throw new Error(`DeepSeek Harness Web UI 返回 HTTP ${response.status}`);
  }
}

// info 判断 Location 头（可缺省/相对/绝对）解析后是否指向 baseUrl 的根路径
function resolvesToRoot(location: string | null, baseUrl: URL): boolean {
  if (!location) return false;
  try {
    const resolved = new URL(location, baseUrl);
    return (
      resolved.origin === baseUrl.origin && resolved.pathname === '/'
    );
  } catch {
    return false;
  }
}

// info 等待启动就绪：解析 stdout URL + HTTP 健康检查，30s 超时 / abort 取消
function waitForReady(
  spawned: ChildProcess,
  secret: string,
  signal: AbortSignal,
): Promise<string> {
  return new Promise((resolve, reject) => {
    let stdout = '';
    let stderr = '';
    let checkingUrl = false;
    let settled = false;

    const cleanup = () => {
      clearTimeout(timeout);
      spawned.stdout?.off('data', onStdout);
      spawned.stderr?.off('data', onStderr);
      spawned.off('error', onError);
      spawned.off('exit', onClosed);
      spawned.off('close', onClosed);
      signal.removeEventListener('abort', onAbort);
      spawned.stdout?.resume();
      spawned.stderr?.resume();
    };
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      const diagnostic = sanitizeDiagnostic(
        [error.message, stderr, stdout].filter(Boolean).join('\n'),
        secret,
      );
      reject(new Error(diagnostic || 'DeepSeek Harness 启动失败'));
    };
    const onStdout = (chunk: Buffer) => {
      stdout = appendBounded(stdout, chunk);
      const readyUrl = parseReadyUrl(stdout);
      if (!readyUrl || checkingUrl) return;
      checkingUrl = true;
      void assertWebReady(readyUrl)
        .then(() => {
          if (settled) return;
          settled = true;
          cleanup();
          resolve(readyUrl);
        })
        .catch((error) =>
          fail(
            error instanceof Error
              ? error
              : new Error('DeepSeek Harness Web UI 不可用'),
          ),
        );
    };
    const onStderr = (chunk: Buffer) => {
      stderr = appendBounded(stderr, chunk);
    };
    const onError = (error: Error) => fail(error);
    const onAbort = () => fail(new Error('DeepSeek Harness 启动已取消'));
    const onClosed = (code: number | null, signalCode: NodeJS.Signals | null) =>
      fail(
        new Error(
          `DeepSeek Harness 就绪前已退出（code ${String(code)}, signal ${String(signalCode)}）`,
        ),
      );
    const timeout = setTimeout(
      () => fail(new Error('DeepSeek Harness 启动超时')),
      START_TIMEOUT_MS,
    );

    spawned.stdout?.on('data', onStdout);
    spawned.stderr?.on('data', onStderr);
    spawned.once('error', onError);
    spawned.once('exit', onClosed);
    spawned.once('close', onClosed);
    signal.addEventListener('abort', onAbort, { once: true });
    if (signal.aborted) onAbort();
  });
}