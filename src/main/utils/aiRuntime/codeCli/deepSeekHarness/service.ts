// info DeepSeek Harness（DSH）托管服务：spawn dsh web + gateway/direct 双模式 + 幂等 start/stop
// info stdout URL 解析 + HTTP 健康检查、Windows taskkill /T 停止、5s 状态轮询由渲染层驱动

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
} from '../../../binary/binaryEnv';
import { probeSystemExecutable } from '../systemProbe';
import { getApiKey } from '../../../openclaw/utils/secure-storage';
import { getProviderService } from '../../../openclaw/services/providers/provider-service';
import type { ProviderAccount } from '../../../openclaw/shared/providers/types';
import { formatGatewayModelId } from '../../../../../shared/utils/apiGateway';
import { redactSecretsInMessage } from '../redact';
import {
  createDeepSeekHarnessDirectIdentity,
  ensureDshHomePatch,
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

// info DSH 配置目录（~/.dsh，对齐原版 external.deepseek_harness.config）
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

// info 网关地址归一化（0.0.0.0/:: 绑定需以 127.0.0.1 访问，IPv6 加方括号）
function gatewayOriginFromBaseUrl(baseUrl: string): string {
  const parsed = new URL(baseUrl);
  const host = parsed.hostname;
  const reachableHost =
    host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host;
  const formattedHost = reachableHost.includes(':')
    ? `[${reachableHost}]`
    : reachableHost;
  const port = parsed.port || '80';
  return `${parsed.protocol}//${formattedHost}:${port}`;
}

// info 解析网关运行时（懒加载避免循环依赖，与 runtime.ts 同源）
async function resolveApiGatewayRuntimeLazy(): Promise<{
  baseUrl: string;
  apiKey: string;
} | null> {
  try {
    const { resolveApiGatewayRuntime } =
      await import('../../runtimes/claudeCode/settingsBuilder');
    return await resolveApiGatewayRuntime();
  } catch {
    return null;
  }
}

interface DeepSeekHarnessRuntime {
  path: string;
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
 * 停止托管 DSH 进程（取消进行中的启动，串行等待停止完成）
 */
export async function stopDeepSeekHarness(): Promise<void> {
  for (const startup of startupAbortControllers) startup.abort();
  await operationMutex.runExclusive(async () => {
    await stopOwnedProcessLocked();
    currentStatus = 'stopped';
    currentUrl = undefined;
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
    mode: input.mode,
    uniqueModelId: input.uniqueModelId,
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
      try {
        currentStatus = 'starting';
        currentUrl = undefined;
        const runtime = await resolveRuntime();
        if (startupAbortController.signal.aborted) {
          throw new Error('DeepSeek Harness 启动已取消');
        }
        const synced = await syncConfig(effectiveInput);
        const projection = synced.projection;
        receipt = synced.receipt;
        if (startupAbortController.signal.aborted) {
          throw new Error('DeepSeek Harness 启动已取消');
        }
        // info 确保 home patch 含 code-runtime 条目（PTC/code 预设依赖 host codeRuntime 服务）
        await ensureDshHomePatch(deepSeekHarnessConfigDir());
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
        currentStatus = 'running';
        currentUrl = readyUrl;
        runningPermissionMode = settings.permissionMode;
        return { success: true, url: readyUrl };
      } catch (error) {
        await stopOwnedProcessLocked().catch(() => undefined);
        if (receipt) await rollbackLaunchConfig(receipt);
        currentStatus = 'error';
        currentUrl = undefined;
        const message =
          error instanceof Error ? error.message : 'DeepSeek Harness 启动失败';
        return { success: false, message: sanitizeDiagnostic(message) };
      }
    });
  } finally {
    startupAbortControllers.delete(startupAbortController);
  }
}

// info 启动失败/取消时回滚配置（磁盘已被他方修改则跳过）
async function rollbackLaunchConfig(
  receipt: DeepSeekHarnessConfigReceipt,
): Promise<void> {
  try {
    await rollbackDeepSeekHarnessConfig(receipt);
  } catch {
    // 回滚失败不阻断启动流程返回
  }
}

// info 定位 dsh 二进制：mise shim 优先，其次系统 PATH 安装
async function resolveRuntime(): Promise<DeepSeekHarnessRuntime> {
  const shimPath = join(
    getMiseShimsDir(),
    process.platform === 'win32' ? 'dsh.exe' : 'dsh',
  );
  if (existsSync(shimPath)) return { path: shimPath };
  const systemPath = await probeSystemExecutable('dsh');
  if (systemPath) return { path: systemPath };
  throw new Error('DeepSeek Harness 未安装');
}

// info 写盘配置（先解析投影再事务写入 ~/.dsh/settings.yaml + .credentials.yaml）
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
  const apiKey = await getApiKey(account.id);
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
function spawnAndWaitForReady(
  runtime: DeepSeekHarnessRuntime,
  projection: DeepSeekHarnessProjection,
  permissionMode: DeepSeekHarnessPermissionMode,
  workspaceDir: string | undefined,
  signal: AbortSignal,
): Promise<string> {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    // info 注入隔离 mise 环境：dsh 经 mise shim 启动，缺 MISE_* 时 shim 无法解析
    // info 托管版本（报 No version is set for shim: dsh），对齐 launcher 的 mergedEnv 语义
    ...getBinaryExecutionEnv(),
    DSH_HOME: deepSeekHarnessConfigDir(),
    DSH_PERMISSION_MODE: permissionMode,
  };
  // info PATH 前置 mise shims + mise bin：shim 解析真实二进制与 node runtime 依赖这些目录
  const shimsDir = getMiseShimsDir();
  const miseBinDir = getMiseBinDir();
  env.PATH = [shimsDir, miseBinDir, process.env.PATH ?? '']
    .filter(Boolean)
    .join(process.platform === 'win32' ? ';' : ':');
  // info 清理本应用注入的受管凭据 env，防止子进程继承旧密钥
  for (const name of Object.keys(env)) {
    if (MANAGED_CREDENTIAL_ENV.test(name)) delete env[name];
  }

  const spawned = spawn(
    runtime.path,
    ['web', '--host', '127.0.0.1', '--port', '0'],
    {
      cwd: workspaceDir ?? tmpdir(),
      env,
      detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    },
  );
  childProcess = spawned;
  const handleTermination = () => handleChildTermination(spawned);
  spawned.once('exit', handleTermination);
  spawned.once('close', handleTermination);
  spawned.on('error', () => {
    if (childProcess === spawned && currentStatus === 'running')
      currentStatus = 'error';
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
function handleChildTermination(terminated: ChildProcess): void {
  if (childProcess !== terminated) return;
  childProcess = null;
  currentUrl = undefined;
  runningPermissionMode = undefined;
  if (stoppingChild === terminated) {
    stoppingChild = null;
    currentStatus = 'stopped';
    return;
  }
  if (currentStatus === 'starting' || currentStatus === 'running') {
    currentStatus = 'error';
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

// info 解析就绪 URL（dsh web 首行输出，含端口合法性校验）
function parseReadyUrl(output: string): string | undefined {
  const match = /^dsh web: (http:\/\/127\.0\.0\.1:(\d{1,5}))(?:\s|$)/m.exec(
    output,
  );
  if (!match) return undefined;
  const port = Number(match[2]);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return undefined;
  const parsed = new URL(match[1]);
  if (
    parsed.protocol !== 'http:' ||
    parsed.hostname !== '127.0.0.1' ||
    parsed.pathname !== '/'
  ) {
    return undefined;
  }
  return parsed.toString().replace(/\/$/, '');
}

// info HTTP 健康检查：Web UI 根路径返回 200 视为就绪
async function assertWebReady(readyUrl: string): Promise<void> {
  const response = await fetch(`${readyUrl}/`, {
    redirect: 'manual',
    signal: AbortSignal.timeout(5000),
  });
  await response.body?.cancel();
  if (response.status !== 200) {
    throw new Error(`DeepSeek Harness Web UI 返回 HTTP ${response.status}`);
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
