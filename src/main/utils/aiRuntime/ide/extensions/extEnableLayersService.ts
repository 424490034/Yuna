/**
 * extEnableLayersService — 按工作区解析扩展启停分层列表。
 *
 * 有工作区时读取 `.yuna/settings.json` 分层快照；无工作区时仅使用全局用户层，
 * 保证扩展面板在不传工作区时行为与旧版一致。
 */
import { aiLogger } from '../../../logger';
import {
	emptyExtensionEnablement,
	resolveExtensionEnablement,
	type ExtensionEnablement,
} from './extEnableListCore';
import { readScopedSettingsLayersReady } from '../settings/settingsScopedService';
import { readGlobalSettingsLayer } from '../settings/settingsStoreBackend';

/** 服务解析输入 */
export interface ResolveWorkspaceExtensionEnablementInput {
	/** 工作区根目录（缺省表示无工作区） */
	readonly workspaceRoot?: string;
	/** 匹配工作目录（缺省取工作区根目录） */
	readonly cwd?: string;
}

/** 构造仅含用户层的快照 */
function userOnlyLayers(): { user: Record<string, unknown>; project: Record<string, unknown>; scopes: [] } {
	return {
		user: Object.fromEntries(readGlobalSettingsLayer()),
		project: {},
		scopes: [],
	};
}

/**
 * 解析指定工作区的扩展启停列表。
 * 无工作区时只读全局用户层；读取失败按空结果兜底，不阻断扩展面板。
 */
export async function resolveWorkspaceExtensionEnablement(
	input: ResolveWorkspaceExtensionEnablementInput,
): Promise<ExtensionEnablement> {
	const workspaceRoot = input.workspaceRoot?.trim();
	try {
		const layers = workspaceRoot
			? await readScopedSettingsLayersReady(workspaceRoot)
			: userOnlyLayers();
		return resolveExtensionEnablement({
			layers,
			cwd: input.cwd?.trim() || workspaceRoot || process.cwd(),
			platform: process.platform,
		});
	} catch (error) {
		aiLogger.warn(
			`[ide-extensions] 扩展启停分层列表读取失败，按空结果处理: ${
				error instanceof Error ? error.message : String(error)
			}`,
		);
		return emptyExtensionEnablement();
	}
}
