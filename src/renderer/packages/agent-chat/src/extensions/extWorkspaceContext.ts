/**
 * extWorkspaceContext — 工作区桥（P1-1b，改用官方受支持入口）。
 *
 * codingame 的 `IWorkspaceContextService` 实际由配置服务覆盖提供的 `WorkspaceService` 承载
 * （`getConfigurationServiceOverride` 注册它，且其 `startup` 依赖 `acquireInstantiationService`）。
 * 因此**不能**以自实现服务顶替（会抛 `workspaceService.acquireInstantiationService is not a function`），
 * 而应经官方导出的 `reinitializeWorkspace(workspace)` 把 IDE 工作区（`file://`）交由原生服务加载。
 *
 * 接线：`reinitializeWorkspace` 须在 `initialize` 之后调用；桥层 `applyWorkspaceProjection()` 负责转换与调用。
 */
import { URI } from '@codingame/monaco-vscode-api/vscode/vs/base/common/uri';
import { reinitializeWorkspace } from '@codingame/monaco-vscode-configuration-service-override';
import type { WorkspaceProjection } from './workspaceFoldersProjection';

/** 最近一次投影（供探针展示） */
let lastProjection: WorkspaceProjection | null = null;

/** 桥是否已生效（成功把工作区交给原生服务） */
let active = false;

/** 由根路径派生稳定工作区 id（同一根重复调用复用同一 id） */
function workspaceIdOf(root: string): string {
	let hash = 0;
	for (let i = 0; i < root.length; i += 1) {
		hash = (hash * 31 + root.charCodeAt(i)) >>> 0;
	}
	return `yuna-ws-${hash.toString(16)}`;
}

/** 发布运行态探针（供 CDP 断言桥是否生效及其文件夹） */
function publishProbe(): void {
	if (typeof globalThis === 'undefined') {
		return;
	}
	(globalThis as { __yunaWorkspaceBridge?: unknown }).__yunaWorkspaceBridge = {
		active,
		state: lastProjection?.state ?? 'empty',
		folders: (lastProjection?.folders ?? []).map((folder) => ({
			path: folder.path,
			name: folder.name,
			index: folder.index,
		})),
	};
}

/**
 * 把 IDE 工作区投影交给原生工作区服务（单根：以文件夹 URI 初始化）。
 *
 * 多根（参考项目）首期不在扩展宿主工作区文件夹中体现（原生 `initialize` 需工作区配置文件承载多根，
 * 属后续增强）；此处始终以主根（folders[0]）初始化，保证 tsserver 拿到真实 `file://` 工程根。
 * 成功返回 true；无根或官方入口不可用返回 false（降级，不抛错）。
 */
export async function applyWorkspaceProjection(projection: WorkspaceProjection): Promise<boolean> {
	lastProjection = projection;
	const root = projection.folders[0]?.path;
	if (!root) {
		active = false;
		publishProbe();
		return false;
	}
	try {
		// info 多根（组合工作区）：有来源工作区文件时以 configPath 让原生工作区服务读取全部文件夹；
		// info 无工作区文件（临时增删参考根）或单根时以主根 URI 初始化（既有行为）
		if (projection.state === 'workspace' && projection.configPath) {
			await reinitializeWorkspace({ id: workspaceIdOf(root), configPath: URI.file(projection.configPath) });
		} else {
			await reinitializeWorkspace({ id: workspaceIdOf(root), uri: URI.file(root) });
		}
		active = true;
		publishProbe();
		return true;
	} catch (error) {
		active = false;
		publishProbe();
		console.warn('[ext-host] 工作区桥初始化失败，回落默认工作区:', error);
		return false;
	}
}

/** 供测试复位内部状态（生产不调用） */
export function resetWorkspaceContextForTest(): void {
	active = false;
	lastProjection = null;
}
