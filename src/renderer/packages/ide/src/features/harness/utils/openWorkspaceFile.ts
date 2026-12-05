/**
 * Harness 工作区文件打开工具：按根探测 rel 归属（文件 / 目录）后用系统默认应用打开
 * 供输入区文件 chip 与对话视图文件 chip 共用
 */
import { IpcMainKey } from '../../../../../../../main/consts';
import type { YunaFolder } from '../../yuna/utils/workspaceFolders';

/** shell 通道类型 */
type Shell = NonNullable<Window['yunaShell']>;

/**
 * 用系统默认应用打开路径（shell:openPath）。
 * @param abs 绝对路径
 * @returns 主进程错误文案（空串=成功）
 */
export async function openSystemPath(abs: string): Promise<string> {
	try {
		const error = (await window.electron?.ipcRenderer.invokeMessage(IpcMainKey.ShellOpenPath, [abs])) as
			| string
			| undefined;
		return typeof error === 'string' ? error : '';
	} catch (err) {
		return err instanceof Error ? err.message : String(err);
	}
}

/**
 * 拼接工作区根与相对路径并规范化（消解 . / .. 段；Windows 接受正斜杠）。
 * @param abs 根绝对路径
 * @param rel 相对路径
 * @returns 规范化后的绝对路径
 */
export function joinWorkspacePath(abs: string, rel: string): string {
	const segments: string[] = [];
	const raw = `${abs.replace(/[\\/]+$/, '')}/${rel.replace(/^[\\/]+/, '')}`;
	for (const segment of raw.split('/')) {
		if (!segment || segment === '.') {
			continue;
		}
		if (segment === '..') {
			segments.pop();
			continue;
		}
		segments.push(segment);
	}
	return segments.join('/');
}

/**
 * 探测 rel 属于哪个工作区根：主项目走缺省根语义，参考项目按 rootKey 路由。
 * @param shell shell 通道
 * @param folders 工作区根列表
 * @param rel 相对路径
 * @returns 命中根（未命中返回 null）
 */
async function probeRoot(
	shell: Shell,
	folders: readonly YunaFolder[],
	rel: string,
): Promise<YunaFolder | null> {
	for (const folder of folders) {
		if (folder.exists === false) {
			continue;
		}
		// info 主项目走缺省根语义（rootKey 缺省=主项目），参考项目按 rootKey 路由
		const rootKey = folder.kind === 'main' ? undefined : folder.rootKey;
		try {
			const fileProbe = (await shell.invoke('fs:readTextPreview', rel, {
				rootKey,
				maxBytes: 1,
			})) as { ok?: boolean } | undefined;
			if (fileProbe?.ok === true) {
				return folder;
			}
			const dirProbe = (await shell.invoke('fs:listDir', rel, {
				rootKey,
				metadata: false,
				ignored: false,
				excludePatterns: [],
			})) as { ok?: boolean; entries?: unknown[] } | undefined;
			if (dirProbe?.ok !== false && Array.isArray(dirProbe?.entries)) {
				return folder;
			}
		} catch {
			// info 当前根探测失败继续下一个根（失联根不参与，已在上方跳过）
		}
	}
	return null;
}

/**
 * 打开工作区相对路径（文件 chip 点击主实现）。
 * @param shell shell 通道
 * @param folders 工作区根列表
 * @param rel 相对路径
 * @returns 错误文案（空串=成功）
 */
export async function openWorkspaceFileRel(
	shell: Shell | undefined,
	folders: readonly YunaFolder[],
	rel: string,
): Promise<string> {
	const cleanRel = rel.trim();
	if (!cleanRel || !shell) {
		return '未挂载工作区，无法打开文件';
	}
	const folder = await probeRoot(shell, folders, cleanRel);
	if (!folder) {
		return `未在工作区中找到：${cleanRel}`;
	}
	return openSystemPath(joinWorkspacePath(folder.absPath, cleanRel));
}
