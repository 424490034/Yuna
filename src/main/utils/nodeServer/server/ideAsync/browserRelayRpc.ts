// info Yuna Browser Relay RPC：状态查询、中继启动、扩展安装与常用浏览器扩展页打开

import type {
  BrowserRelayRpcRequest,
  BrowserRelayRpcResponse,
} from '../../../../../shared/ide/browserRelay';
import { getIdeToolWorkerClient } from '../../../ai/tools/ide/IdeToolWorkerClient';
import { readBundledEngineVersion } from '../../../ai/tools/ide/engineVersion';
import {
  installBrowserRelayExtension,
  openBrowserExtensionsPage,
  openBrowserRelayExtensionFolder,
  readBrowserRelayStatus,
  resolveBrowserRelayEngineBuild,
} from '../../../aiRuntime/ide/browser/browserRelayCore';
import { ensureBrowserRelayExtensionUpgrade } from '../../../aiRuntime/ide/browser/browserRelayUpgradeAssembly';
import {
  installV2BrowserRelayExtension,
  installV2BrowserRelayNativeHost,
  rollbackV2BrowserRelayExtension,
  rollbackV2BrowserRelayNativeHost,
  uninstallV2BrowserRelayNativeHost,
} from '../../../aiRuntime/ide/browser/v2/actions';
// info 扩展文件重装后请求已连接扩展立即重载（引擎 relay 不再改写 Yuna 扩展目录）
import { requestDownloadExtensionReload } from '../../../downloadBridge/extensionReload';
import type { LogicFuncProps } from '../../router';

type Props = LogicFuncProps<BrowserRelayRpcRequest, BrowserRelayRpcResponse>;

/** 读取当前引擎版本：优先随包清单，缺少时回退 worker 握手版本，失败不阻断状态查询 */
async function readEngineVersion(): Promise<string> {
  const bundled = await readBundledEngineVersion();
  if (bundled) {
    return bundled;
  }
  try {
    return await getIdeToolWorkerClient().getEngineVersion();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn(`[browserRelay] 读取引擎版本失败: ${message}`);
    return '';
  }
}

/** /ide/browser-relay/rpc 入口 */
export default async function browserRelayRpc(
  props: Props,
): Promise<BrowserRelayRpcResponse> {
  const body = (props?.requestBody?.body ?? {}) as Partial<BrowserRelayRpcRequest>;
  const action = body.action;
  if (
    action !== 'status' &&
    action !== 'ensure' &&
    action !== 'install' &&
    action !== 'openExtensions' &&
    action !== 'openFolder' &&
    action !== 'installV2' &&
    action !== 'rollbackV2' &&
    action !== 'installNativeHost' &&
    action !== 'rollbackNativeHost' &&
    action !== 'uninstallNativeHost' &&
    action !== 'migrateLegacy'
  ) {
    return { ok: false, error: 'invalid-action' };
  }

  try {
    // info ensure/install/installV2 需要引擎版本，状态查询不触发 worker
    const needsEngineVersion =
      action === 'ensure' || action === 'install' || action === 'installV2';
    const engineVersion = needsEngineVersion ? await readEngineVersion() : '';
    // info 版本 + 构建双驱动：应用升级但引擎版本不变时也要重写/重载扩展
    const engineBuild = resolveBrowserRelayEngineBuild();
    if (action === 'ensure') {
      await ensureBrowserRelayExtensionUpgrade(engineVersion, engineBuild);
      await getIdeToolWorkerClient().ensureBrowserRelay();
      await ensureBrowserRelayExtensionUpgrade(engineVersion, engineBuild);
    }
    if (action === 'install') {
      await installBrowserRelayExtension(engineVersion, engineBuild);
      requestDownloadExtensionReload();
    }
    if (action === 'installV2') {
      const result = await installV2BrowserRelayExtension(engineVersion, engineBuild);
      if (!result.ok) {
        const status = await readBrowserRelayStatus(engineVersion || undefined);
        return { ok: false, status, error: result.error ?? 'install-v2-failed' };
      }
    }
    if (action === 'rollbackV2') {
      const result = await rollbackV2BrowserRelayExtension();
      if (!result.ok) {
        const status = await readBrowserRelayStatus(engineVersion || undefined);
        return { ok: false, status, error: result.error ?? 'rollback-v2-failed' };
      }
    }
    if (action === 'installNativeHost') {
      const result = await installV2BrowserRelayNativeHost();
      if (!result.ok) {
        const status = await readBrowserRelayStatus(engineVersion || undefined);
        return { ok: false, status, error: result.reason ?? 'install-native-host-failed' };
      }
    }
    if (action === 'rollbackNativeHost') {
      const result = await rollbackV2BrowserRelayNativeHost();
      if (!result.ok) {
        const status = await readBrowserRelayStatus(engineVersion || undefined);
        return { ok: false, status, error: result.reason ?? 'rollback-native-host-failed' };
      }
    }
    if (action === 'uninstallNativeHost') {
      const result = await uninstallV2BrowserRelayNativeHost();
      if (!result.ok) {
        const status = await readBrowserRelayStatus(engineVersion || undefined);
        return { ok: false, status, error: 'uninstall-native-host-failed' };
      }
    }
    const status = await readBrowserRelayStatus(engineVersion || undefined);
    if (action === 'openExtensions') {
      const opened = await openBrowserExtensionsPage(status.browser);
      return opened
        ? { ok: true, status }
        : { ok: false, status, error: 'default-browser-unsupported' };
    }
    if (action === 'openFolder') {
      const opened = await openBrowserRelayExtensionFolder();
      return opened
        ? { ok: true, status }
        : { ok: false, status, error: 'open-folder-failed' };
    }
    return { ok: true, status };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
