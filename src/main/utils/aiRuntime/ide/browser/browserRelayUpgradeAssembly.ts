// info Yuna Browser Relay 升级装配：应用侧原子改写扩展文件，并在空闲时请求扩展重载
// info 忙碌（有 CDP 客户端）或未连接时只置“待重载”标记，状态层提示用户或下次空闲重试

import {
  installBrowserRelayExtension,
  probeRelayService,
  resolveBrowserRelayExtensionDir,
  resolveBrowserRelayExtensionSourceDir,
} from './browserRelayCore';
import {
  readInstalledManifestHasSidePanel,
  readInstalledRelayExtensionInfo,
  readSourceRelayExtensionName,
} from './browserRelayExtensionFiles';
import { purgeNonLoadableExtensionEntries } from './v2/install';
// info 扩展写盘后的重载出口（桥接服务注册的轻量发送器）
import { requestDownloadExtensionReload } from '../../../downloadBridge/extensionReload';
// info 待生效重载标记：状态层读取，用于提示“重载扩展/重启 Chrome 后生效”
import { setBrowserRelayReloadPending } from './browserRelayReloadState';
import {
  planRelayExtensionUpgrade,
  type RelayExtensionUpgradeAction,
  type RelayExtensionUpgradePlan,
} from '../../../ai/tools/ide/worker/browserRelayUpgrade';

/** 升级装配结果 */
export interface BrowserRelayExtensionUpgradeResult {
  /** 最终动作 */
  action: RelayExtensionUpgradeAction;
  /** 判定原因（品牌恢复时为 branding-restored） */
  reason: string;
  /** 是否已改写安装文件 */
  wrote: boolean;
  /** 安装目录中的版本 */
  installedVersion?: string;
  /** 安装目录中的构建标识 */
  installedBuild?: string;
  /** relay 上报的运行版本 */
  runningVersion?: string;
}

/** 升级判定与安装信息的组合 */
interface UpgradeDecision {
  /** 升级判定 */
  plan: RelayExtensionUpgradePlan;
  /** 安装版本 */
  installedVersion?: string;
  /** 安装构建 */
  installedBuild?: string;
  /** 运行版本 */
  runningVersion?: string;
  /** 扩展当前是否连接（连接时写盘后请求重载） */
  connected: boolean;
  /** relay 当前是否空闲（无 CDP 客户端；连接且空闲才立即重载） */
  idle: boolean;
  /** 是否需要恢复 Yuna 品牌 */
  needsRebrand: boolean;
}

/** 计算升级判定的共享步骤 */
async function decideUpgrade(
  engineVersion: string,
  engineBuild?: string,
): Promise<UpgradeDecision> {
  const extensionDir = resolveBrowserRelayExtensionDir();
  const installed = await readInstalledRelayExtensionInfo(extensionDir);
  const probe = await probeRelayService();
  const plan = planRelayExtensionUpgrade({
    engineVersion,
    ...(engineBuild ? { engineBuild } : {}),
    ...(installed.version ? { installedVersion: installed.version } : {}),
    ...(installed.build ? { installedBuild: installed.build } : {}),
    ...(probe.extensionVersion ? { runningVersion: probe.extensionVersion } : {}),
    connected: probe.connected,
    ...(probe.relayProtocol === undefined ? {} : { relayProtocol: probe.relayProtocol }),
    ...(probe.extensionProtocol === undefined
      ? {}
      : { extensionProtocol: probe.extensionProtocol }),
  });
  // info 已知 CDP 客户端数且大于 0 时视为忙碌；旧 relay 未上报该字段时按空闲处理
  const idle = probe.cdpClients === undefined || probe.cdpClients === 0;
  const brandingName = await readSourceRelayExtensionName(
    resolveBrowserRelayExtensionSourceDir(),
  );
  const brandingDrift = installed.installed && !!brandingName && installed.name !== brandingName;
  // info 扩展仍在旧版本运行时不抢写品牌，避免与 relay 原地改写竞争
  const safeToRebrand =
    brandingDrift && (!probe.connected || probe.extensionVersion === engineVersion);
  return {
    plan,
    ...(installed.version ? { installedVersion: installed.version } : {}),
    ...(installed.build ? { installedBuild: installed.build } : {}),
    ...(probe.extensionVersion ? { runningVersion: probe.extensionVersion } : {}),
    connected: probe.connected,
    idle,
    needsRebrand: safeToRebrand,
  };
}

/** 组装升级结果 */
function toResult(
  decision: UpgradeDecision,
  override?: {
    action?: RelayExtensionUpgradeAction;
    reason?: string;
    wrote: boolean;
    installedVersion?: string;
    installedBuild?: string;
  },
): BrowserRelayExtensionUpgradeResult {
  const installedVersion = override?.installedVersion ?? decision.installedVersion;
  const installedBuild = override?.installedBuild ?? decision.installedBuild;
  return {
    action: override?.action ?? decision.plan.action,
    reason: override?.reason ?? decision.plan.reason,
    wrote: override?.wrote ?? false,
    ...(installedVersion ? { installedVersion } : {}),
    ...(installedBuild ? { installedBuild } : {}),
    ...(decision.runningVersion ? { runningVersion: decision.runningVersion } : {}),
  };
}

/**
 * 空闲时请求扩展重载：未连接或忙碌（有 CDP 客户端）时不打断，置待生效标记等待下次 ensure。
 * 送达数为 0（下载桥未连接）时同样置标记，供状态层提示用户重载或重启 Chrome。
 * @returns 重载请求是否已送达
 */
function reloadWhenIdle(decision: UpgradeDecision): boolean {
  if (!decision.connected || !decision.idle) {
    setBrowserRelayReloadPending(true);
    return false;
  }
  const delivered = requestDownloadExtensionReload();
  setBrowserRelayReloadPending(delivered === 0);
  return delivered > 0;
}

/**
 * 确保已安装扩展与服务端版本一致。
 * 返回建议动作；需要升级时由应用侧写盘，并在空闲时请求已连接扩展重载（引擎不再改写 Yuna 扩展目录）。
 */
export async function ensureBrowserRelayExtensionUpgrade(
  engineVersion: string,
  engineBuild?: string,
): Promise<BrowserRelayExtensionUpgradeResult> {
  if (!engineVersion) {
    return { action: 'none', reason: 'engine-version-unknown', wrote: false };
  }

  // info 合并扩展（含 side_panel）由显式 installV2 维护，禁止旧弹出式升级流程将其覆盖降级
  const installedDir = resolveBrowserRelayExtensionDir();
  if (await readInstalledManifestHasSidePanel(installedDir)) {
    // info 原地清除浏览器拒绝加载的条目（如 __tests__），修复历史安装被污染无法加载的问题
    await purgeNonLoadableExtensionEntries(installedDir);
    return { action: 'none', reason: 'merged-side-panel', wrote: false };
  }

  const decision = await decideUpgrade(engineVersion, engineBuild);
  const { plan } = decision;
  const install = (): Promise<string> =>
    engineBuild
      ? installBrowserRelayExtension(engineVersion, engineBuild)
      : installBrowserRelayExtension(engineVersion);

  // info 需要重载的场景：写盘升级/重装，或文件已一致但运行中的扩展仍旧版
  const needsReload =
    plan.action === 'upgrade' || plan.action === 'reinstall' || plan.action === 'reload';
  const shouldWrite =
    plan.action === 'upgrade' || plan.action === 'reinstall' || decision.needsRebrand;
  if (!shouldWrite) {
    // info 文件未变：仍有待重载的旧版扩展时，空闲下补一次重载
    if (needsReload) {
      reloadWhenIdle(decision);
    } else {
      setBrowserRelayReloadPending(false);
    }
    return toResult(decision, { wrote: false });
  }

  await install();
  if (needsReload) {
    reloadWhenIdle(decision);
  } else {
    setBrowserRelayReloadPending(false);
  }
  if (decision.needsRebrand && plan.action === 'none') {
    return toResult(decision, { reason: 'branding-restored', wrote: true });
  }
  return toResult(decision, {
    wrote: true,
    installedVersion: engineVersion,
    ...(engineBuild ? { installedBuild: engineBuild } : {}),
  });
}


