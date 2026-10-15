/**
 * lspInstallState — 语言服务器安装状态的持久化与查询。
 *
 * 状态文件损坏或缺失时一律回落空白状态（不让脏数据阻断下载与启用）。
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { createEmptyStateFile } from './lspServerTypes';
import type { LspInstallStateFile, LspServerId, LspServerInstallState } from './lspServerTypes';

/** 读取状态文件（缺失/损坏回落空白状态） */
export async function readInstallState(filePath: string): Promise<LspInstallStateFile> {
	try {
		const raw = await fs.readFile(filePath, 'utf-8');
		const parsed = JSON.parse(raw) as Partial<LspInstallStateFile> | null;
		if (!parsed || typeof parsed !== 'object') {
			return createEmptyStateFile();
		}
		return {
			version: 1,
			servers: parsed.servers && typeof parsed.servers === 'object' ? parsed.servers : {},
			enabled: parsed.enabled === true,
			workspaceBridge: parsed.workspaceBridge === true,
		};
	} catch {
		return createEmptyStateFile();
	}
}

/** 写入状态文件（自动建目录；先写临时文件再原子改名，避免半截文件） */
export async function writeInstallState(filePath: string, state: LspInstallStateFile): Promise<void> {
	await fs.mkdir(path.dirname(filePath), { recursive: true });
	const tmp = `${filePath}.tmp-${process.pid}`;
	await fs.writeFile(tmp, JSON.stringify(state, null, 2), 'utf-8');
	await fs.rename(tmp, filePath);
}

/** 合并单个服务器状态（返回新对象，不修改入参） */
export function upsertServerState(
	state: LspInstallStateFile,
	patch: LspServerInstallState
): LspInstallStateFile {
	return {
		...state,
		servers: { ...state.servers, [patch.id]: { ...state.servers[patch.id], ...patch } },
	};
}

/** 设置总开关（返回新对象） */
export function withEnabled(state: LspInstallStateFile, enabled: boolean): LspInstallStateFile {
	return { ...state, enabled };
}

/** 设置工作区桥开关（返回新对象） */
export function withWorkspaceBridge(state: LspInstallStateFile, workspaceBridge: boolean): LspInstallStateFile {
	return { ...state, workspaceBridge };
}

/** 读取单个服务器状态（缺省返回未安装且未启用） */
export function serverStateOf(state: LspInstallStateFile, id: LspServerId): LspServerInstallState {
	return state.servers[id] ?? { id, version: '', status: 'not-installed', enabled: false };
}

/** 是否可用（已安装且已启用） */
export function isServerUsable(state: LspInstallStateFile, id: LspServerId): boolean {
	const entry = state.servers[id];
	return entry?.status === 'installed' && entry.enabled === true;
}
