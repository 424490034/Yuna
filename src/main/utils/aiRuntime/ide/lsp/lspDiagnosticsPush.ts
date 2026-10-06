/**
 * lspDiagnosticsPush — 通用 LSP 诊断的主进程推送。
 *
 * 语言服务器的 `publishDiagnostics` 由 LspLanguageService 缓存后经 `onDiagnostics`
 * 分发到此处，广播给全部 IDE 窗口；渲染层实时更新 Monaco markers。
 * 诊断推送属于长响应流式场景，按项目约定走 Electron IPC（nodeServer 请求/响应不适用）。
 */
import { BrowserWindow } from 'electron';
import type { PublishDiagnosticsParams } from 'vscode-languageserver-protocol';
import { getGenericLspService } from '../../../nodeServer/server/ideAsync/lspRpcCore';
import { toMonacoDiagnostics } from './lspResultMapping';
import type { MonacoDiagnosticDto } from './lspResultMapping';

/** IPC 推送通道名（渲染层 subscribeLspDiagnostics 消费；mock 侧 yunaShellMock.ts 有同值锚定注释，改动须同步） */
export const LSP_DIAGNOSTICS_CHANNEL = 'yuna-shell:lspDiagnostics';

/** 推送载荷：文件 uri + Monaco 形状诊断数组 */
export interface LspDiagnosticsPayload {
	/** 文档 uri（file 协议） */
	uri: string;
	/** Monaco 形状诊断（1 起始坐标） */
	diagnostics: MonacoDiagnosticDto[];
}

/** 目标窗口存活判定（销毁窗口的 webContents.send 会抛错） */
function isSendable(window: BrowserWindow): boolean {
	return Boolean(window && !window.isDestroyed() && !window.webContents.isDestroyed());
}

/** 把诊断广播给给定窗口集合；返回首个发送失败（无失败返回 null） */
export function pushDiagnosticsToWindows(
	uri: string,
	diagnostics: MonacoDiagnosticDto[],
	windows: readonly BrowserWindow[]
): unknown {
	const payload: LspDiagnosticsPayload = { uri, diagnostics };
	let lastError: unknown = null;
	for (const window of windows) {
		if (!isSendable(window)) {
			continue;
		}
		try {
			window.webContents.send(LSP_DIAGNOSTICS_CHANNEL, payload);
		} catch (error) {
			// info 单窗口发送失败仅记录并继续，不影响其余窗口接收
			lastError = error;
		}
	}
	return lastError;
}

/** 订阅句柄登记（按服务实例登记，供退出清理） */
const pushUnsubscribers = new WeakMap<object, () => void>();

/** 挂接诊断推送（幂等）：语言服务器诊断 → IPC 广播；返回解绑函数 */
export function attachLspDiagnosticsPush(windows?: readonly BrowserWindow[]): () => void {
	const service = getGenericLspService();
	const existing = pushUnsubscribers.get(service);
	if (existing) {
		return existing;
	}
	const unsubscribe = service.onDiagnostics((_serverId: string, params: PublishDiagnosticsParams) => {
		const diagnostics = toMonacoDiagnostics(params.diagnostics ?? []);
		const targets = windows && windows.length > 0 ? windows : BrowserWindow.getAllWindows();
		pushDiagnosticsToWindows(params.uri, diagnostics, targets);
	});
	pushUnsubscribers.set(service, unsubscribe);
	return unsubscribe;
}

/** 退出/重建时的清理（解除服务订阅并移除登记） */
export function detachLspDiagnosticsPush(): void {
	const service = getGenericLspService();
	const unsubscribe = pushUnsubscribers.get(service);
	if (unsubscribe) {
		unsubscribe();
		pushUnsubscribers.delete(service);
	}
}
