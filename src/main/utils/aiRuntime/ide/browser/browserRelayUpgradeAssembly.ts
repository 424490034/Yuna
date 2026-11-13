// info Yuna Browser Relay 升级装配：按版本与能力协商选择原地改写、自动重载或手动重载
// info 安装文件落后且扩展支持自更新时交由 relay 原地改写并重载；否则应用侧原子改写并提示重载

import {
  installBrowserRelayExtension,
  probeRelayService,
  resolveBrowserRelayExtensionDir,
  resolveBrowserRelayExtensionSourceDir,
} from './browserRelayCore';
import {
  readInstalledRelayExtensionInfo,
  readSourceRelayExtensionName,
} from './browserRelayExtensionFiles';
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
  /** relay 上报的运行版本 */
  runningVersion?: string;
}

/** 升级判定与安装信息的组合 */
interface UpgradeDecision {
  /** 升级判定 */
  plan: RelayExtensionUpgradePlan;
  /** 安装版本 */
  installedVersion?: string;
  /** 运行版本 */
  runningVersion?: string;
  /** 是否需要恢复 Yuna 品牌 */
  needsRebrand: boolean;
}

/** 计算升级判定的共享步骤 */
async function decideUpgrade(engineVersion: string): Promise<UpgradeDecision> {
  const extensionDir = resolveBrowserRelayExtensionDir();
  const installed = await readInstalledRelayExtensionInfo(extensionDir);
  const probe = await probeRelayService();
  const plan = planRelayExtensionUpgrade({
    engineVersion,
    ...(installed.version ? { installedVersion: installed.version } : {}),
    ...(probe.extensionVersion ? { runningVersion: probe.extensionVersion } : {}),
    connected: probe.connected,
    ...(probe.relayProtocol === undefined ? {} : { relayProtocol: probe.relayProtocol }),
    ...(probe.extensionProtocol === undefined
      ? {}
      : { extensionProtocol: probe.extensionProtocol }),
  });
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
    ...(probe.extensionVersion ? { runningVersion: probe.extensionVersion } : {}),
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
  },
): BrowserRelayExtensionUpgradeResult {
  const installedVersion = override?.installedVersion ?? decision.installedVersion;
  return {
    action: override?.action ?? decision.plan.action,
    reason: override?.reason ?? decision.plan.reason,
    wrote: override?.wrote ?? false,
    ...(installedVersion ? { installedVersion } : {}),
    ...(decision.runningVersion ? { runningVersion: decision.runningVersion } : {}),
  };
}

/**
 * 确保已安装扩展与服务端版本一致。
 * 返回建议动作；只有应用侧可安全改写的场景才真正写盘，自动重载场景留给 relay。
 */
export async function ensureBrowserRelayExtensionUpgrade(
  engineVersion: string,
): Promise<BrowserRelayExtensionUpgradeResult> {
  if (!engineVersion) {
    return { action: 'none', reason: 'engine-version-unknown', wrote: false };
  }

  const decision = await decideUpgrade(engineVersion);
  const { plan } = decision;

  // info 扩展可自更新且安装文件落后：交给 relay 原地改写并请求重载
  if (plan.action === 'upgrade' && plan.autoReload) {
    return toResult(decision, { wrote: false });
  }

  const shouldWrite =
    plan.action === 'upgrade' || plan.action === 'reinstall' || decision.needsRebrand;
  if (!shouldWrite) {
    return toResult(decision, { wrote: false });
  }

  await installBrowserRelayExtension(engineVersion);
  if (decision.needsRebrand && plan.action === 'none') {
    return toResult(decision, { reason: 'branding-restored', wrote: true });
  }
  return toResult(decision, { wrote: true, installedVersion: engineVersion });
}


