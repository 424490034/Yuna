/**
 * extCommandRuntime — 扩展命令在 IDE 命令面板中的发现与执行（P3-3 Step 4）。
 *
 * Spike 结论：清单 `contributes.commands` **不会**自动注册到 vscode 命令服务，也不会自动
 * 出现在 IDE 自研命令面板里，故需要显式接线：
 * - 发现：主进程按已启用扩展清单汇总命令（`extensions:commands`），面板据此列举；
 * - 执行：走 vscode 命令服务（扩展 `activate()` 里 `registerCommand` 的处理器即挂在此服务上）。
 *
 * 执行前按激活索引触发 `onCommand:*` 激活（复用 extHostRuntime 的激活运行时），
 * 保证「命令面板执行扩展命令」能真正激活尚未启动的扩展。
 */
import { axiosInstance } from '../../../config/setupAxios';
import { NodeIPCServerUrl } from '../../../consts/request';
import { getExtActivationRuntime } from '../../../../../agent-chat/src/extensions/extActivationRuntime';

/** 命令面板条目 */
export interface ExtPaletteCommand {
	/** 命令 id */
	id: string;
	/** 展示标题 */
	title: string;
	/** 归属扩展 id */
	extensionId: string;
}

/** 调用扩展 RPC（与安装/宿主链路同一入口） */
async function callExtensionsRpc<T extends Record<string, unknown>>(body: Record<string, unknown>): Promise<T> {
	const response = await axiosInstance.post(NodeIPCServerUrl.IdeExtensionsRpc, body);
	return response.data as T;
}

/** 列举已启用扩展声明的命令（失败返回空数组：命令面板降级为内置动作，不阻断） */
export async function listExtensionCommands(): Promise<ExtPaletteCommand[]> {
	try {
		const resp = await callExtensionsRpc<{ ok?: boolean; items?: ExtPaletteCommand[] }>({
			action: 'extensions:commands',
		});
		return resp.items ?? [];
	} catch (error) {
		console.warn('[ext-host] 扩展命令列举失败，命令面板降级:', error);
		return [];
	}
}

/**
 * 执行扩展命令：先按激活索引触发 `onCommand:*` 激活，再交给 vscode 命令服务执行。
 * 命令未注册（扩展未提供处理器）时抛错，由调用方如实提示。
 */
export async function executeExtensionCommand(id: string): Promise<void> {
	getExtActivationRuntime()?.notifyCommand(id);
	// info 动态导入：vscode 扩展 API 体积大且要求宿主引导完成，静态导入会把加载时机提前到模块求值期
	const vscode = await import('vscode');
	await vscode.commands.executeCommand(id);
}
