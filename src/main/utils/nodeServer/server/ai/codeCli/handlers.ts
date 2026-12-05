// info 编码 CLI 后端 handler（配置/安装/升级/版本/终端/provider 解析）

import { BinaryPreferenceStore } from '../../../store/ai/binaryPreference';
import type {
  CodeCliConfigs,
  CodeCliId,
  CodeCliToolState,
  ResolvedProviderConfig,
  TerminalInfo,
} from '../../../../../../shared/types/codeCli';
import { CODE_CLI_TOOL_PRESET_MAP } from '../../../../../../shared/data/presets/codeCliTools';
import { BinaryManager } from '../../../../binary/BinaryManager';
import { getAvailableTerminals } from '../../../../aiRuntime/codeCli/terminals';
import { checkClaudeLogin } from '../../../../aiRuntime/codeCli/claudeLogin';
import { runCodeCliDoctor } from '../../../../aiRuntime/codeCli/doctor';
import type { CodeCliDoctorReport } from '../../../../aiRuntime/codeCli/doctor';
import { installCliSkill, uninstallCliSkill } from '../../../../aiRuntime/codeCli/skills';
import { probeSystemExecutable, refreshSystemProbe } from '../../../../aiRuntime/codeCli/systemProbe';
import {
  enqueueWrite,
  createEmptyState,
  resolveProviderConfig,
  saveInstallStatus,
  maskApiKey,
  runPackageInstall,
  isToolInstallInFlight,
} from './runtime';
import { ensureAcpAdapter, hasAcpAdapter } from './acpAdapter';

// info 启动 CLI 工具（拆分至 launch.ts 保持文件行数合规）
export { launchToolHandler } from './launch';

// info 获取配置（per-tool map）
// info 每次打开面板实时探测系统安装（availability 现场计算语义，不依赖持久化标记）：
// info - 失效探测缓存并刷新 shell env：PATH 字符串同步取最新值（否则外部新装 CLI 落在新 PATH 目录时探测永远查不到）
// info - not-installed 工具探测系统 PATH，命中则置为 installed-system（面板识别但不受托管）
// info - installed-system 工具复查：系统安装已消失则降级 not-installed，允许面板重新安装
// info - installing/updating 中断残留自愈：进程被强杀时状态机无法闭合，按磁盘事实纠正（否则 ACP 菜单长期过滤掉该工具）
export async function getConfigHandler(): Promise<{ data: CodeCliConfigs }> {
  await refreshSystemProbe();
  const states = await BinaryPreferenceStore.getToolStates();
  const allIds = Object.keys(CODE_CLI_TOOL_PRESET_MAP) as CodeCliId[];
  const pending = allIds.filter((id) => {
    const st = states[id];
    return (
      !st ||
      st.installStatus === 'not-installed' ||
      st.installStatus === 'installed-system'
    );
  });
  // info 中断残留候选：仅取真实不在安装锁内的工具，避免误改正在执行的安装状态
  const interrupted = allIds.filter((id) => {
    const status = states[id]?.installStatus;
    return (
      (status === 'installing' || status === 'updating') &&
      !isToolInstallInFlight(id)
    );
  });
  if (interrupted.length > 0) {
    await Promise.all(
      interrupted.map(async (id) => {
        const preset = CODE_CLI_TOOL_PRESET_MAP[id];
        if (!preset) return;
        // info 磁盘是事实源：托管版本存在即视为安装已完成，纠正为 installed 并补齐版本
        let managedVersion: string | null = null;
        try {
          managedVersion = await BinaryManager.getInstalledVersion(id);
        } catch {
          managedVersion = null;
        }
        if (managedVersion) {
          await enqueueWrite(async () => {
            // info 写队列内复查：排队期间可能已启动新的安装，此时不得改写其状态机
            if (isToolInstallInFlight(id)) return;
            const cur = await BinaryPreferenceStore.getToolStates();
            const curState = cur[id];
            const status = curState?.installStatus;
            if (status !== 'installing' && status !== 'updating') return;
            // info 自愈为已装：清空历史失败原因与旧自报版本，避免残留错误态污染面板
            const next = {
              ...(curState ?? createEmptyState()),
              installStatus: 'installed' as const,
              version: managedVersion,
            };
            delete next.installError;
            delete next.reportedVersion;
            await BinaryPreferenceStore.setToolState(id, next);
          });
          return;
        }
        // info 托管未装：系统 PATH 命中则降级 installed-system，否则回到 not-installed 允许重新安装
        const sysPath = await probeSystemExecutable(preset.executable);
        await enqueueWrite(async () => {
          // info 写队列内复查：排队期间可能已启动新的安装，此时不得改写其状态机
          if (isToolInstallInFlight(id)) return;
          const cur = await BinaryPreferenceStore.getToolStates();
          const curState = cur[id];
          const status = curState?.installStatus;
          if (status !== 'installing' && status !== 'updating') return;
          const next = {
            ...(curState ?? createEmptyState()),
            installStatus: (sysPath ? 'installed-system' : 'not-installed') as CodeCliToolState['installStatus'],
          };
          delete next.installError;
          await BinaryPreferenceStore.setToolState(id, next);
        });
      }),
    );
  }
  if (pending.length > 0) {
    await Promise.all(
      pending.map(async (id) => {
        const preset = CODE_CLI_TOOL_PRESET_MAP[id];
        if (!preset) return;
        const sysPath = await probeSystemExecutable(preset.executable);
        if (sysPath) {
          // info 命中系统安装：仅对未托管安装（not-installed）标记 installed-system，installed 托管状态不受影响
          await enqueueWrite(async () => {
            const cur = await BinaryPreferenceStore.getToolStates();
            const curState = cur[id];
            if (!curState || curState.installStatus === 'not-installed') {
              await BinaryPreferenceStore.setToolState(id, {
                ...(curState ?? createEmptyState()),
                installStatus: 'installed-system',
              });
            }
          });
          return;
        }
        // info 未命中系统安装：复查原 installed-system 标记，系统 CLI 已被外部卸载则降级为 not-installed
        if (states[id]?.installStatus === 'installed-system') {
          await enqueueWrite(async () => {
            const cur = await BinaryPreferenceStore.getToolStates();
            const curState = cur[id];
            if (curState?.installStatus === 'installed-system') {
              await BinaryPreferenceStore.setToolState(id, {
                ...curState,
                installStatus: 'not-installed',
              });
            }
          });
        }
      }),
    );
  }
  // info 返回最新（含系统安装回填/降级与中断态自愈结果）
  return { data: await BinaryPreferenceStore.getToolStates() };
}

// info 轻量读取配置（仅返回 store 快照，不做系统探测/状态回填）
// info 供面板活跃期轮询使用：getConfigHandler 每次清缓存并重探系统 PATH，不适合高频调用
export async function getConfigsLiteHandler(): Promise<{ data: CodeCliConfigs }> {
  return { data: await BinaryPreferenceStore.getToolStates() };
}

// info 保存配置（字段级合并：仅更新可写业务字段，保护 installStatus/version/current 等运行时状态不被前端旧快照覆盖，写队列串行化）
export async function saveConfigHandler({
  requestBody,
}: {
  requestBody: { body: CodeCliConfigs };
}): Promise<{ data: { ok: boolean } }> {
  const incoming = requestBody.body;
  await enqueueWrite(async () => {
    const existing = await BinaryPreferenceStore.getToolStates();
    const merged: CodeCliConfigs = { ...existing };
    for (const [toolId, incomingState] of Object.entries(incoming)) {
      const prev = merged[toolId as CodeCliId];
      if (!prev) {
        merged[toolId as CodeCliId] = incomingState;
        continue;
      }
      // info 可写字段：providers/terminal/directory/current/acpEnabled/parameters（current 为前端显式选择的当前 provider，acpEnabled 为前端 ACP 对话接入开关，
      // info parameters 为启动副指令，空串表示清空）；
      // info 保护 installStatus/version/latestVersion 等后端维护的运行时状态不被前端旧快照覆盖
      // info current 允许清空（置 null）：用属性存在性判断而非 ??，否则 null 会被 ?? 保留旧值
      merged[toolId as CodeCliId] = {
        ...prev,
        providers: incomingState?.providers ?? prev.providers,
        terminal: incomingState?.terminal ?? prev.terminal,
        directory: incomingState?.directory ?? prev.directory,
        parameters: incomingState?.parameters ?? prev.parameters,
        current:
          incomingState && 'current' in incomingState
            ? incomingState.current
            : prev.current,
        acpEnabled:
          incomingState && 'acpEnabled' in incomingState
            ? incomingState.acpEnabled === true
            : prev.acpEnabled,
      };
    }
    // info 归一化为全值 Record：CodeCliConfigs 键放宽 string 后为 Partial，存储层需完整映射
    const toolStates: Record<string, CodeCliToolState> = {};
    for (const [toolId, state] of Object.entries(merged)) {
      if (state) toolStates[toolId] = state;
    }
    await BinaryPreferenceStore.edit({ toolStates });
  });
  return { data: { ok: true } };
}

// info 安装工具（mise 执行委托 BinaryManager；系统跳过/幂等/状态机保留）
export async function installToolHandler({
  requestBody,
}: {
  requestBody: { body: { toolId: string } };
}): Promise<{ data: { ok: boolean; message?: string; version?: string } }> {
  const toolId = requestBody.body.toolId;
  const preset = CODE_CLI_TOOL_PRESET_MAP[toolId as CodeCliId];
  // info 自定义工具（非 preset）：按 name 薄委托（BinaryManager.installTool 对已装无 target 内建 no-op），
  // info 不做系统跳过/面板幂等——系统 PATH 命中与否由 BinaryManager 事实决策
  if (!preset) {
    const result = await runPackageInstall(toolId, 'installing');
    return { data: result };
  }
  // info 系统已有安装时跳过重复安装（保留）：安装前强制刷新系统探测缓存，命中则标记 installed-system 并返回
  await refreshSystemProbe({ force: true });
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
  // info 面板幂等（保留）：自家已托管安装时再次点击安装 → no-op 返回成功
  const currentStates = await BinaryPreferenceStore.getToolStates();
  if (currentStates[preset.id]?.installStatus === 'installed') {
    return {
      data: {
        ok: true,
        message: '该 CLI 已安装，无需重复安装',
      },
    };
  }
  // info 实际安装委托 runPackageInstall（互斥锁 + installing/installed/error 状态机 + installed 复验 + own latest 缓存失效内建）
  const result = await runPackageInstall(preset.id, 'installing');
  // info 安装成功后强制刷新系统探测缓存，避免会话内按 stale PATH 判定未装
  if (result.ok) {
    await refreshSystemProbe({ force: true });
    // info 技能随安装同步（失败不阻断安装结果）
    await installCliSkill(preset).catch(() => undefined);
    // info adapter 型 CLI 随安装补齐 ACP adapter（失败仅记录，状态行承载重试）
    if (hasAcpAdapter(preset.id)) {
      const adapter = await ensureAcpAdapter(preset.id);
      if (!adapter.ok) {
        return {
          data: {
            ...result,
            message: `${result.message ? `${result.message}；` : ''}${adapter.message ?? 'ACP adapter 安装失败'}`,
          },
        };
      }
    }
  }
  return { data: result };
}

// info 升级工具（mise 执行委托 BinaryManager；installed-system 拒绝保留；updating/installed/error 状态机）
export async function upgradeToolHandler({
  requestBody,
}: {
  requestBody: { body: { toolId: string; targetVersion?: string } };
}): Promise<{ data: { ok: boolean; message?: string; version?: string } }> {
  const { toolId, targetVersion } = requestBody.body;
  const preset = CODE_CLI_TOOL_PRESET_MAP[toolId as CodeCliId];
  // info 自定义工具（非 preset）：按 name 薄委托，不做 installed-system 拒绝（自定义工具无系统探测）
  if (!preset) {
    const result = await runPackageInstall(toolId, 'updating', targetVersion);
    if (result.ok) {
      await refreshSystemProbe({ force: true });
    }
    return { data: result };
  }
  // info 系统安装不受面板托管（保留）：拒绝升级，避免 lay down shadow copy
  const currentStates = await BinaryPreferenceStore.getToolStates();
  if (currentStates[preset.id]?.installStatus === 'installed-system') {
    return {
      data: {
        ok: false,
        message: '系统安装的 CLI 不支持在面板中升级',
      },
    };
  }
  // info 升级委托 runPackageInstall（互斥锁 + updating/installed/error 状态机；显式 target 时 upgradeTool 内建 mise prune 清理旧版本；含 installed 复验 + own latest 缓存失效）
  const result = await runPackageInstall(preset.id, 'updating', targetVersion);
  if (result.ok) {
    await refreshSystemProbe({ force: true });
    // info 升级后按 preset pin 重新确保 ACP adapter（adapter 版本独立于 CLI 版本）
    if (hasAcpAdapter(preset.id)) {
      const adapter = await ensureAcpAdapter(preset.id);
      if (!adapter.ok) {
        return {
          data: {
            ...result,
            message: `${result.message ? `${result.message}；` : ''}${adapter.message ?? 'ACP adapter 安装失败'}`,
          },
        };
      }
    }
  }
  return { data: result };
}

// info 移除工具（mise 执行委托 BinaryManager；installed-system 拒绝保留；卸载后状态重置）
export async function removeToolHandler({
  requestBody,
}: {
  requestBody: { body: { toolId: string } };
}): Promise<{ data: { ok: boolean; message?: string } }> {
  const { toolId } = requestBody.body;
  const preset = CODE_CLI_TOOL_PRESET_MAP[toolId as CodeCliId];
  // info 自定义工具（非 preset）：按 name 薄委托，不做 installed-system 拒绝；
  // info 卸载后仅重置状态，不刷新系统探测缓存（自定义工具无系统探测）
  if (!preset) {
    const result = await BinaryManager.removeTool(toolId);
    if (!result.ok) {
      return { data: result };
    }
    await BinaryPreferenceStore.setToolState(toolId, {
      ...createEmptyState(),
      installStatus: 'not-installed',
    });
    return { data: { ok: true } };
  }
  // info 系统安装不受面板托管（保留）：拒绝卸载，避免 lay down shadow copy
  const currentStates = await BinaryPreferenceStore.getToolStates();
  if (currentStates[preset.id]?.installStatus === 'installed-system') {
    return {
      data: {
        ok: false,
        message: '系统安装的 CLI 不支持在面板中卸载',
      },
    };
  }
  // info 卸载委托 BinaryManager（fail-closed 预检 / 依赖扫描 / 清理 / 复验残留全部内建）
  const result = await BinaryManager.removeTool(preset.id);
  if (!result.ok) {
    return { data: result };
  }
  // info adapter 型 CLI 卸载时同步移除 ACP adapter（失败不阻断 CLI 卸载，避免残留进程锁）
  if (hasAcpAdapter(preset.id)) {
    await BinaryManager.removeAcpAdapter(preset.id).catch(() => undefined);
  }
  // info 重置状态（保留）：卸载后置 not-installed（setToolState 内部写队列串行化，与安装状态写天然互斥）
  await BinaryPreferenceStore.setToolState(preset.id, {
    ...createEmptyState(),
    installStatus: 'not-installed',
  });
  // info 技能随卸载移除（归属校验不通过则保持不动）
  await uninstallCliSkill(preset).catch(() => undefined);
  await refreshSystemProbe({ force: true });
  return { data: { ok: true } };
}

// info 检测已安装版本（委托 BinaryManager，mise ls --json 实时查询）
// info 无条件按 name 查询：preset 命中时 preset.id === toolId 行为等价；自定义工具同样按 name 查询
export async function checkVersionHandler({
  requestBody,
}: {
  requestBody: { body: { toolId: string } };
}): Promise<{ data: { version: string | null } }> {
  return {
    data: {
      version: await BinaryManager.getInstalledVersion(requestBody.body.toolId),
    },
  };
}

// info 检测 npm 最新版本（委托 BinaryManager，preset prerelease 特性内建）
// info 无条件按 name 查询：preset 命中时 preset.id === toolId 行为等价；自定义工具同样按 name 查询
export async function getLatestVersionHandler({
  requestBody,
}: {
  requestBody: { body: { toolId: string } };
}): Promise<{ data: { version: string | null } }> {
  return {
    data: {
      version: await BinaryManager.getLatestVersion(requestBody.body.toolId),
    },
  };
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

// info 执行编程 CLI 域诊断（托管工具健康 + Claude 登录态），结论供设置页提示
export async function diagnoseHandler(): Promise<{ data: CodeCliDoctorReport }> {
  return { data: await runCodeCliDoctor() };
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
