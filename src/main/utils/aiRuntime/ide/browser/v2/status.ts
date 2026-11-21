// info Browser Relay v2 状态汇总：side panel 安装、原生主机、发现端点和旧扩展迁移提示
// info 状态只读，不触发安装或启动服务，供设置页与 RPC 状态查询复用

import os from 'node:os';

import type { BrowserRelayV2Info } from '../../../../../../shared/ide/browserRelay';
import { decideRelayTransport, type RelayTransport } from './fallback';
import {
  buildMigrationNotice,
  listV2ExtensionBackups,
  readInstalledV2Extension,
  readLegacyPopupInstall,
  resolveV2ExtensionPaths,
} from './install';
import { detectRelayNativeHostInstalled, readRelayEndpoint, resolveRelaySharedDir } from './runtime';

/** v2 状态输入 */
export interface BrowserRelayV2StatusInput {
  /** 应用 userData 目录 */
  userDataDir: string;
  /** 旧 popup 扩展目录 */
  legacyDir: string;
  /** 共享发现目录，缺省按平台推导 */
  sharedDir?: string;
  /** 目标平台 */
  platform?: NodeJS.Platform;
  /** 用户主目录 */
  home?: string;
  /** 配置目录 */
  configHome?: string;
  /** 是否强制旧通道 */
  forceLegacy?: boolean;
}

/** 读取 v2 状态 */
export async function readBrowserRelayV2Status(
  input: BrowserRelayV2StatusInput,
): Promise<BrowserRelayV2Info> {
  const platform = input.platform ?? process.platform;
  const home = input.home ?? os.homedir();
  const configHome = input.configHome ?? process.env.XDG_CONFIG_HOME ?? `${home}/.config`;
  const { targetDir, backupRoot } = resolveV2ExtensionPaths(input.userDataDir);
  const installed = await readInstalledV2Extension(targetDir);
  const legacy = await readLegacyPopupInstall(input.legacyDir);
  const discovery = await readRelayEndpoint(
    input.sharedDir ?? resolveRelaySharedDir({ platform, home }),
  );
  const nativeHostInstalled = await detectRelayNativeHostInstalled({
    userDataDir: input.userDataDir,
    platform,
    home,
    configHome,
  });
  const decision = decideRelayTransport({
    sidePanelInstalled: installed.installed,
    nativeHostInstalled,
    legacyPopupInstalled: legacy.installed,
    discoveryAvailable: discovery.available,
    nativeHostSupported: platform === 'win32' || platform === 'darwin' || platform === 'linux',
    forceLegacy: input.forceLegacy,
  });
  const migration = await buildMigrationNotice({
    legacyDir: input.legacyDir,
    targetDir,
    sidePanelInstalled: installed.installed,
  });
  const backups = await listV2ExtensionBackups(backupRoot);
  const manifestValid = installed.validation ? installed.validation.valid : false;
  return {
    sidePanelInstalled: installed.installed,
    ...(installed.version ? { sidePanelVersion: installed.version } : {}),
    ...(installed.build ? { build: installed.build } : {}),
    manifestValid,
    nativeHostInstalled,
    discoveryAvailable: discovery.available,
    transport: decision.transport as RelayTransport,
    transportReason: decision.reason,
    transportHint: decision.hint,
    legacyFallback: decision.legacyFallback,
    rollbackAvailable: backups.length > 0,
    legacyMigration: migration,
    sidePanelDir: targetDir,
  };
}
