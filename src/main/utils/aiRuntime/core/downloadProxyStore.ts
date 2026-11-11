// info 本地下载代理设置读取（主进程侧）：设置快照顶层 downloadProxySettings 键
// info 未配置/非法时回退环境变量代理链，保证下载链路与模型代理的环境变量约定一致

import { StoreStorageKey } from '../../../consts';
import { getIdeYunaSettingsStore } from '../ide/chat/ideYunaSettingsStore';
import type { ProxyEnvRecord } from '../../../../shared/ide/proxySettings';
import {
	buildDownloadProxyEnvOverrides,
	resolveDownloadProxySettings,
	type ResolvedDownloadProxy,
} from './downloadProxyCore';

/** 读取下载代理设置原始值（非对象时返回 undefined，由解析层回落默认） */
export function readDownloadProxySettingsRaw(): unknown {
	try {
		const snapshot = getIdeYunaSettingsStore().get(
			StoreStorageKey.IdeYunaSettingsStore,
		) as { downloadProxySettings?: unknown } | undefined;
		return snapshot?.downloadProxySettings;
	} catch {
		return undefined;
	}
}

/** 解析当前生效的本地下载代理（设置页优先，未启用回退环境变量链） */
export function resolveDownloadProxy(
	env: ProxyEnvRecord = process.env,
): ResolvedDownloadProxy {
	return resolveDownloadProxySettings(readDownloadProxySettingsRaw(), env);
}

/** 派生当前生效的下载代理子进程环境变量（未启用返回空对象） */
export function resolveDownloadProxyEnvOverrides(): Record<string, string> {
	return buildDownloadProxyEnvOverrides(resolveDownloadProxy());
}
