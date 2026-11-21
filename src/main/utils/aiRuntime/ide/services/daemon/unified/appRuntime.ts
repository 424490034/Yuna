/**
 * appRuntime — 主进程内的统一守护进程单例。
 *
 * 启动时连接（必要时拉起）守护进程；退出时关闭客户端并停止守护进程。
 * 入口复用既有 daemon 构建产物，通过 `YUNA_DAEMON_UNIFIED=1` 分流。
 */

import { app } from 'electron';

import { resolveBrokerScriptPath } from '../brokerPath';
import type { DaemonClient } from './protocol';
import { createDaemonSupervisor, type DaemonSupervisor } from './supervisor';

/** 进程内单例 */
let supervisor: DaemonSupervisor | undefined;

/**
 * 取得监督器单例。
 * @returns 监督器
 */
export function getUnifiedDaemonSupervisor(): DaemonSupervisor {
	if (!supervisor) {
		const appRoot = app.isPackaged ? process.resourcesPath : process.cwd();
		supervisor = createDaemonSupervisor({
			userDataDir: app.getPath('userData'),
			build: app.getVersion(),
			entryPath: resolveBrokerScriptPath(appRoot, app.isPackaged),
		});
	}
	return supervisor;
}

/**
 * 取得守护进程客户端（按需连接）。
 * @returns 客户端
 */
export function getUnifiedDaemonClient(): DaemonClient {
	return getUnifiedDaemonSupervisor().client();
}

/**
 * 应用启动时确认守护进程可用。
 * 失败只记录诊断，不阻塞窗口创建。
 */
export async function startUnifiedDaemonForApp(): Promise<void> {
	await getUnifiedDaemonSupervisor().ensureRunning();
}

/**
 * 应用退出时关闭客户端并停止守护进程。
 */
export async function shutdownUnifiedDaemonForApp(): Promise<void> {
	const current = supervisor;
	supervisor = undefined;
	await current?.dispose();
}
