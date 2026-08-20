// info 编码 CLI 后端 handler（配置/安装/升级/版本/终端/provider 解析）

import { CodeCliStore } from '../../../store/ai/codeCli';
import type {
  CodeCliConfigs,
  CodeCliId,
  ResolvedProviderConfig,
  TerminalInfo,
} from '../../../../../../shared/types/codeCli';
import { CODE_CLI_TOOL_PRESET_MAP } from '../../../../../../shared/data/presets/codeCliTools';
import {
  uninstallPackage,
  getInstalledVersion,
  getLatestVersion,
  findDependentPackages,
  prunePackage,
  invalidateLatestVersionCache,
} from '../../../../aiRuntime/codeCli/packageManager';
import { getAvailableTerminals } from '../../../../aiRuntime/codeCli/terminals';
import { checkClaudeLogin } from '../../../../aiRuntime/codeCli/claudeLogin';
import { probeSystemExecutable, refreshSystemProbe, clearSystemProbeCache } from '../../../../aiRuntime/codeCli/systemProbe';
import {
  enqueueWrite,
  createEmptyState,
  resolveProviderConfig,
  runPackageInstall,
  saveInstallStatus,
  maskApiKey,
} from './runtime';

// info 启动 CLI 工具（拆分至 launch.ts 保持文件行数合规）
export { launchToolHandler } from './launch';

// info 获取配置（per-tool map）
// info 每次打开面板实时探测系统安装（对齐原版 availability 现场计算语义，不依赖持久化标记）：
// info - 清空探测缓存：会话内外部新装/卸载系统 CLI 可被感知（PATH 字符串仍用 shell env 缓存）
// info - not-installed 工具探测系统 PATH，命中则置为 installed-system（面板识别但不受托管）
// info - installed-system 工具复查：系统安装已消失则降级 not-installed，允许面板重新安装
export async function getConfigHandler(): Promise<{ data: CodeCliConfigs }> {
  clearSystemProbeCache();
  const configs = await CodeCliStore.getConfigs();
  const pending = (Object.keys(CODE_CLI_TOOL_PRESET_MAP) as CodeCliId[]).filter(
    (id) => {
      const st = configs[id];
      return (
        !st ||
        st.installStatus === 'not-installed' ||
        st.installStatus === 'installed-system'
      );
    },
  );
  if (pending.length > 0) {
    await Promise.all(
      pending.map(async (id) => {
        const preset = CODE_CLI_TOOL_PRESET_MAP[id];
        if (!preset) return;
        const sysPath = await probeSystemExecutable(preset.executable);
        if (sysPath) {
          // info 命中系统安装：仅对未托管安装（not-installed）标记 installed-system，installed 托管状态不受影响
          await enqueueWrite(async () => {
            const cur = await CodeCliStore.getConfigs();
            const curState = cur[id];
            if (!curState || curState.installStatus === 'not-installed') {
              cur[id] = {
                ...(curState ?? createEmptyState()),
                installStatus: 'installed-system',
              };
              await CodeCliStore.saveConfigs(cur);
            }
          });
          return;
        }
        // info 未命中系统安装：复查原 installed-system 标记，系统 CLI 已被外部卸载则降级为 not-installed
        if (configs[id]?.installStatus === 'installed-system') {
          await enqueueWrite(async () => {
            const cur = await CodeCliStore.getConfigs();
            const curState = cur[id];
            if (curState?.installStatus === 'installed-system') {
              cur[id] = { ...curState, installStatus: 'not-installed' };
              await CodeCliStore.saveConfigs(cur);
            }
          });
        }
      }),
    );
  }
  // info 返回最新（含系统安装回填/降级结果）
  return { data: await CodeCliStore.getConfigs() };
}

// info 轻量读取配置（仅返回 store 快照，不做系统探测/状态回填）
// info 供面板活跃期轮询使用：getConfigHandler 每次清缓存并重探系统 PATH，不适合高频调用
export async function getConfigsLiteHandler(): Promise<{ data: CodeCliConfigs }> {
  return { data: await CodeCliStore.getConfigs() };
}

// info 保存配置（字段级合并：仅更新可写业务字段，保护 installStatus/version/current 等运行时状态不被前端旧快照覆盖，写队列串行化）
export async function saveConfigHandler({
  requestBody,
}: {
  requestBody: { body: CodeCliConfigs };
}): Promise<{ data: { ok: boolean } }> {
  const incoming = requestBody.body;
  await enqueueWrite(async () => {
    const existing = await CodeCliStore.getConfigs();
    const merged: CodeCliConfigs = { ...existing };
    for (const [toolId, incomingState] of Object.entries(incoming)) {
      const prev = merged[toolId as CodeCliId];
      if (!prev) {
        merged[toolId as CodeCliId] = incomingState;
        continue;
      }
      // info 可写字段：providers/terminal/directory/current（current 为前端显式选择的当前 provider，允许更新）；
      // info 保护 installStatus/version/latestVersion 等后端维护的运行时状态不被前端旧快照覆盖
      // info current 允许清空（置 null）：用属性存在性判断而非 ??，否则 null 会被 ?? 保留旧值
      merged[toolId as CodeCliId] = {
        ...prev,
        providers: incomingState?.providers ?? prev.providers,
        terminal: incomingState?.terminal ?? prev.terminal,
        directory: incomingState?.directory ?? prev.directory,
        current:
          incomingState && 'current' in incomingState
            ? incomingState.current
            : prev.current,
      };
    }
    await CodeCliStore.saveConfigs(merged);
  });
  return { data: { ok: true } };
}

// info 安装工具（真实 npm install + 版本回读，不持有写队列）
export async function installToolHandler({
  requestBody,
}: {
  requestBody: { body: { toolId: string } };
}): Promise<{ data: { ok: boolean; message?: string; version?: string } }> {
  const preset = CODE_CLI_TOOL_PRESET_MAP[requestBody.body.toolId as CodeCliId];
  if (!preset)
    return {
      data: {
        ok: false,
        message: `未知的 CLI 工具: ${requestBody.body.toolId}`,
      },
    };
  // info 系统已有安装时跳过重复安装（对齐原版 External-satisfied no-op：绝不 lay down shadow copy）
  // info 安装前刷新系统探测缓存与 shell 环境：面板打开期间外部新装系统 CLI 可被感知，
  // info 避免基于 stale PATH 判定未安装而误装 mise 副本（对齐 cherry installByNameImpl 前置 refreshShellEnv）
  await refreshSystemProbe();
  const sysPath = await probeSystemExecutable(preset.executable);
  if (sysPath) {
    await saveInstallStatus(preset.id, 'installed-system');
    return {
      data: {
        ok: true,
        message: '检测到系统已安装该 CLI，跳过重复安装',
      },
    };
  }
  // info 面板幂等：自家已托管安装时再次点击安装 → no-op 返回成功（避免无谓重装导致版本漂移）
  const currentConfigs = await CodeCliStore.getConfigs();
  if (currentConfigs[preset.id]?.installStatus === 'installed') {
    return {
      data: {
        ok: true,
        message: '该 CLI 已安装，无需重复安装',
      },
    };
  }
  const result = await runPackageInstall(preset, 'installing');
  // info 安装成功后失效系统探测缓存并刷新 shell 环境，避免会话内仍按旧 PATH 判定未安装
  if (result.ok) {
    await refreshSystemProbe();
    // info 安装后失效最新版本缓存，下次查询按需刷新
    invalidateLatestVersionCache(preset.packageName);
  }
  return {
    data: result,
  };
}

// info 升级工具（支持指定版本定向升级；未指定则重装 latest，不持有写队列）
export async function upgradeToolHandler({
  requestBody,
}: {
  requestBody: { body: { toolId: string; targetVersion?: string } };
}): Promise<{ data: { ok: boolean; message?: string; version?: string } }> {
  const { toolId, targetVersion } = requestBody.body;
  const preset = CODE_CLI_TOOL_PRESET_MAP[toolId as CodeCliId];
  if (!preset)
    return {
      data: {
        ok: false,
        message: `未知的 CLI 工具: ${toolId}`,
      },
    };
  // info 系统安装不受面板托管：拒绝升级（对齐原版 system source 只读语义，避免 lay down shadow copy）
  const currentConfigs = await CodeCliStore.getConfigs();
  if (currentConfigs[preset.id]?.installStatus === 'installed-system') {
    return {
      data: {
        ok: false,
        message: '系统安装的 CLI 不支持在面板中升级',
      },
    };
  }
  const result = await runPackageInstall(preset, 'updating', targetVersion);
  // info 升级成功后失效系统探测缓存并刷新 shell 环境
  if (result.ok) {
    await refreshSystemProbe();
    // info 升级后清理废弃旧版本安装（尽力而为，失败不影响升级结果）
    await prunePackage(preset.packageName, preset).catch(() => undefined);
    // info 升级后失效最新版本缓存，下次查询按需刷新
    invalidateLatestVersionCache(preset.packageName);
  }
  return {
    data: result,
  };
}

// info 移除工具（npm uninstall + 重置状态）
export async function removeToolHandler({
  requestBody,
}: {
  requestBody: { body: { toolId: string } };
}): Promise<{ data: { ok: boolean; message?: string } }> {
  const { toolId } = requestBody.body;
  const preset = CODE_CLI_TOOL_PRESET_MAP[toolId as CodeCliId];
  if (!preset) {
    return { data: { ok: false, message: `未知的 CLI 工具: ${toolId}` } };
  }

  // info 系统安装不受面板托管，拒绝卸载（对齐原版 system source 只读语义）
  const currentConfigs = await CodeCliStore.getConfigs();
  if (currentConfigs[preset.id]?.installStatus === 'installed-system') {
    return {
      data: {
        ok: false,
        message: '系统安装的 CLI 不支持在面板中卸载',
      },
    };
  }

  // info fail-closed 预检：卸载属破坏性操作，先确认 mise 后端可读且无依赖牵连；
  // info 扫描失败（mise 不可读/输出异常）时拒绝卸载，避免在状态不可确认时盲目执行 unuse/uninstall
  let dependents: string[];
  try {
    dependents = await findDependentPackages(preset.packageName);
  } catch (error) {
    return {
      data: {
        ok: false,
        message: `无法确认安装状态，已阻止卸载：${
          error instanceof Error ? error.message : String(error)
        }`,
      },
    };
  }
  if (dependents.length > 0) {
    return {
      data: {
        ok: false,
        message: `存在依赖该 CLI 的已安装工具，无法安全卸载：${dependents.join('、')}`,
      },
    };
  }

  // info 卸载（外部进程调用，不持有写队列）
  const result = await uninstallPackage(preset.packageName, preset);
  if (!result.ok) {
    return { data: { ok: false, message: result.message } };
  }

  // info 卸载后验证：产物仍可探测 → 视为清理失败（对齐原版 cleanup_failed 语义）
  const residual = await getInstalledVersion(preset);
  if (residual) {
    return {
      data: {
        ok: false,
        message: '卸载未完全生效，仍检测到可执行文件，请稍后重试',
      },
    };
  }

  // info 重置状态：在写队列内读取最新 configs 后落库
  await enqueueWrite(async () => {
    const configs = await CodeCliStore.getConfigs();
    configs[preset.id] = {
      ...createEmptyState(),
      installStatus: 'not-installed',
    };
    await CodeCliStore.saveConfigs(configs);
  });
  // info 卸载成功后失效系统探测缓存并刷新 shell 环境，避免残留旧探测结果
  await refreshSystemProbe();

  return { data: { ok: true } };
}

// info 检测已安装版本（读全局 bin 目录下可执行文件）
export async function checkVersionHandler({
  requestBody,
}: {
  requestBody: { body: { toolId: string } };
}): Promise<{ data: { version: string | null } }> {
  const preset = CODE_CLI_TOOL_PRESET_MAP[requestBody.body.toolId as CodeCliId];
  if (!preset) return { data: { version: null } };
  return { data: { version: await getInstalledVersion(preset) } };
}

// info 检测 npm 最新版本
export async function getLatestVersionHandler({
  requestBody,
}: {
  requestBody: { body: { toolId: string } };
}): Promise<{ data: { version: string | null } }> {
  const preset = CODE_CLI_TOOL_PRESET_MAP[requestBody.body.toolId as CodeCliId];
  if (!preset) return { data: { version: null } };
  // info preset 透传 prerelease 查询特性（DSH 最新版本可能为预发布）
  return { data: { version: await getLatestVersion(preset.packageName, preset) } };
}

// info 获取可用终端列表（三平台 + 缓存）
export async function getAvailableTerminalsHandler(): Promise<{
  data: { terminals: TerminalInfo[] };
}> {
  return { data: { terminals: await getAvailableTerminals() } };
}

// info 探测 Claude OAuth 登录状态（只读不取值：mac Keychain / 其余平台凭据文件）
export async function checkClaudeLoginHandler(): Promise<{
  data: { loggedIn: boolean; source: 'keychain' | 'file' | 'none' };
}> {
  return { data: await checkClaudeLogin() };
}

// info 解析 Provider 配置（单一路径，无网关兜底；apiKey 脱敏后返回，完整密钥仅在后端内部使用）
export async function resolveProviderHandler({
  requestBody,
}: {
  requestBody: { body: { providerId: string } };
}): Promise<{ data: ResolvedProviderConfig | null }> {
  const { providerId } = requestBody.body;
  if (!providerId) return { data: null };
  const resolved = await resolveProviderConfig(providerId);
  if (!resolved) return { data: null };
  return {
    data: {
      ...resolved,
      apiKey: resolved.apiKey ? maskApiKey(resolved.apiKey) : null,
    },
  };
}
