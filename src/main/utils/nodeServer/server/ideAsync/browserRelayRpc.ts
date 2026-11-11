// info Yuna Browser Relay RPC：状态查询、中继启动、扩展安装与常用浏览器扩展页打开

import type {
  BrowserRelayRpcRequest,
  BrowserRelayRpcResponse,
} from '../../../../../shared/ide/browserRelay';
import { getIdeToolWorkerClient } from '../../../ai/tools/ide/IdeToolWorkerClient';
import {
  installBrowserRelayExtension,
  openBrowserExtensionsPage,
  openBrowserRelayExtensionFolder,
  readBrowserRelayStatus,
} from '../../../aiRuntime/ide/browser/browserRelayCore';
import type { LogicFuncProps } from '../../router';

type Props = LogicFuncProps<BrowserRelayRpcRequest, BrowserRelayRpcResponse>;

/** 读取当前引擎版本（worker 未就绪时返回空串，不阻断状态查询） */
async function readEngineVersion(): Promise<string> {
  try {
    return await getIdeToolWorkerClient().getEngineVersion();
  } catch {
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
    action !== 'openFolder'
  ) {
    return { ok: false, error: 'invalid-action' };
  }

  try {
    if (action === 'ensure') {
      await getIdeToolWorkerClient().ensureBrowserRelay();
    }
    const engineVersion = await readEngineVersion();
    if (action === 'install') {
      await installBrowserRelayExtension(engineVersion);
    }
    const status = await readBrowserRelayStatus(engineVersion);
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
