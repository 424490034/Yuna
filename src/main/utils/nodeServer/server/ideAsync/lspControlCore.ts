/**
 * lspControlCore — 语言服务器管理入口（状态查询 / 安装 / 卸载 / 启停）。
 *
 * 安装为长任务：RPC 立即返回 started，渲染层轮询状态获取进度与结果；
 * 安装/卸载/启停后都会使会话配置缓存失效，让下一次编辑按新配置路由。
 */
import { app } from 'electron';
import { aiLogger } from '../../../logger';
import { collectLanguageIntentSignals } from '../../../aiRuntime/ide/lsp/languageIntentProbe';
import type { LanguageIntentSignal } from '../../../aiRuntime/ide/lsp/languageIntentProbe';
import { installLspServer, uninstallLspServer } from '../../../aiRuntime/ide/lsp/lspInstallService';
import { readInstallState, serverStateOf, upsertServerState, withWorkspaceBridge, writeInstallState } from '../../../aiRuntime/ide/lsp/lspInstallState';
import { stateFileUnder } from '../../../aiRuntime/ide/lsp/lspInstallPaths';
import { LSP_SERVER_REGISTRY } from '../../../aiRuntime/ide/lsp/lspServerRegistry';
import type { LspInstallStatus, LspServerId } from '../../../aiRuntime/ide/lsp/lspServerTypes';
import type { DownloadProgress } from '../../../aiRuntime/ide/lsp/lspDownload';
import { getGenericLspService } from './lspRpcCore';
import { getIdeYunaSettingsStore } from '../../../aiRuntime/ide/chat/ideYunaSettingsStore';
import { StoreStorageKey } from '../../../../consts';
import {
  isOperatorWorkspaceDiagnosticsEnabled,
  WORKSPACE_DIAGNOSTICS_DEFAULT,
} from '../../../aiRuntime/ide/settings/operatorWorkspaceDiagnosticsGate';

/** 单个语言服务器的管理视图 */
export interface LspServerStatusDto {
	/** 标识 */
	id: LspServerId;
	/** 展示名 */
	displayName: string;
	/** 锁定版本 */
	version: string;
	/** 许可标识 */
	license: string;
	/** 是否提供自动下载（false 表示需自行提供，不置灰、不禁用） */
	autoDownload: boolean;
	/** 安装状态 */
	status: LspInstallStatus;
	/** 已安装版本 */
	installedVersion: string;
	/** 是否启用 */
	enabled: boolean;
	/** 最近失败原因 */
	error?: string;
	/** 意图信号（仅用于是否主动提示，绝不作能力门禁） */
	present: boolean;
	/** 命中的可执行文件名 */
	matched?: string;
	/** 安装进度（安装中才有值） */
	progress?: DownloadProgress;
}

/** 语言支持总览 */
export interface LspStatusDto {
	/** 总开关 */
	enabled: boolean;
	/** 工作区桥开关（把 IDE 工作区投射到扩展宿主的语言服务；实验性） */
	workspaceBridge: boolean;
	/** 工作区诊断门（lsp.workspaceDiagnostics，仅操作者层可改） */
	workspaceDiagnostics: boolean;
	/** 各语言服务器状态 */
	servers: LspServerStatusDto[];
}

/** 意图信号缓存（避免每次轮询都扫 PATH） */
let signalsCache: { at: number; signals: LanguageIntentSignal[] } | null = null;

/** 信号缓存有效期（ms） */
const SIGNALS_TTL_MS = 5_000;

/** 正在安装的语言服务器 */
const installing = new Set<LspServerId>();

/** 安装进度（内存态，不落盘） */
const installProgress = new Map<LspServerId, DownloadProgress>();

/** 取意图信号（带短缓存） */
function intentSignals(): LanguageIntentSignal[] {
	if (signalsCache && Date.now() - signalsCache.at < SIGNALS_TTL_MS) {
		return signalsCache.signals;
	}
	const signals = collectLanguageIntentSignals();
	signalsCache = { at: Date.now(), signals };
	return signals;
}

/** 查询语言支持总览（状态 + 信号 + 进度） */
export async function getLspStatus(): Promise<LspStatusDto> {
	const state = await readInstallState(stateFileUnder(app.getPath('userData')));
	const signals = new Map(intentSignals().map((signal) => [signal.id, signal]));
	return {
		enabled: state.enabled,
		workspaceBridge: state.workspaceBridge,
		workspaceDiagnostics: isOperatorWorkspaceDiagnosticsEnabled(),
		servers: LSP_SERVER_REGISTRY.map((entry) => {
			const installed = serverStateOf(state, entry.id);
			const signal = signals.get(entry.id);
			return {
				id: entry.id,
				displayName: entry.displayName,
				version: entry.version,
				license: entry.license,
				autoDownload: entry.autoDownload,
				status: installed.status,
				installedVersion: installed.version,
				enabled: installed.enabled,
				...(installed.error ? { error: installed.error } : {}),
				present: signal?.present === true,
				...(signal?.matched ? { matched: signal.matched } : {}),
				...(installProgress.has(entry.id) ? { progress: installProgress.get(entry.id) } : {}),
			};
		}),
	};
}

/** 启动安装（后台执行；已在安装中时幂等返回） */
export function startLspInstall(id: LspServerId): { ok: boolean; error?: string } {
	const entry = LSP_SERVER_REGISTRY.find((item) => item.id === id);
	if (!entry) {
		return { ok: false, error: 'unknown-server' };
	}
	if (!entry.autoDownload) {
		return { ok: false, error: 'no-distribution' };
	}
	if (installing.has(id)) {
		return { ok: true };
	}
	installing.add(id);
	void installLspServer(id, {
		userDataDir: app.getPath('userData'),
		onProgress: (progress) => installProgress.set(id, progress),
	})
		.then(() => {
			void getGenericLspService().invalidate();
		})
		.catch((error: unknown) => {
			aiLogger.error(`[ide-lsp] ${id} 安装失败：${error instanceof Error ? error.message : String(error)}`);
		})
		.finally(() => {
			installing.delete(id);
			installProgress.delete(id);
		});
	return { ok: true };
}

/** 卸载语言服务器 */
export async function removeLspServer(id: LspServerId): Promise<{ ok: boolean; error?: string }> {
	try {
		await uninstallLspServer(id, app.getPath('userData'));
		await getGenericLspService().invalidate();
		return { ok: true };
	} catch (error: unknown) {
		return { ok: false, error: error instanceof Error ? error.message : String(error) };
	}
}

/** 设置语言支持总开关 */
export async function setLanguageSupportEnabled(enabled: boolean): Promise<{ ok: boolean }> {
	const path = stateFileUnder(app.getPath('userData'));
	const state = await readInstallState(path);
	await writeInstallState(path, { ...state, enabled });
	// info 关闭时立即停止全部会话；开启时下次编辑按需重建
	await getGenericLspService().invalidate();
	return { ok: true };
}

/** 设置工作区桥开关（实验性；下次启动生效，用于把 IDE 工作区投射到扩展宿主语言服务） */
export async function setWorkspaceBridge(workspaceBridge: boolean): Promise<{ ok: boolean }> {
	const path = stateFileUnder(app.getPath('userData'));
	const state = await readInstallState(path);
	await writeInstallState(path, withWorkspaceBridge(state, workspaceBridge));
	return { ok: true };
}

/** 设置单个语言服务器启用状态 */
export async function setLspServerEnabled(id: LspServerId, enabled: boolean): Promise<{ ok: boolean; error?: string }> {
	const path = stateFileUnder(app.getPath('userData'));
	const state = await readInstallState(path);
	const current = serverStateOf(state, id);
	if (current.status !== 'installed') {
		return { ok: false, error: 'not-installed' };
	}
	await writeInstallState(path, upsertServerState(state, { ...current, enabled }));
	await getGenericLspService().invalidate();
	return { ok: true };
}

/** 设置工作区诊断门（lsp.workspaceDiagnostics；仅操作者层，项目配置不可覆写） */
export function setWorkspaceDiagnostics(enabled: boolean): { ok: boolean } {
	const snapshot =
		(getIdeYunaSettingsStore().get(StoreStorageKey.IdeYunaSettingsStore) as Record<string, unknown> | undefined) ??
		{};
	const lsp =
		snapshot.lsp && typeof snapshot.lsp === 'object' && !Array.isArray(snapshot.lsp)
			? { ...(snapshot.lsp as Record<string, unknown>) }
			: {};
	// info 关闭时显式落 false；开启时清除覆盖回落默认开启，保持设置面语义一致
	if (enabled === WORKSPACE_DIAGNOSTICS_DEFAULT) {
		delete lsp.workspaceDiagnostics;
	} else {
		lsp.workspaceDiagnostics = enabled;
	}
	getIdeYunaSettingsStore().set(StoreStorageKey.IdeYunaSettingsStore, { ...snapshot, lsp });
	return { ok: true };
}
