/**
 * store — 守护进程的轻量持久化。
 *
 * 保存单位快照、启动规格与模块状态，供守护进程换届或崩溃后恢复。
 * 写入采用临时文件 + 重命名，读取损坏记录按无效处理，不猜测内容。
 */

import fs from 'node:fs';
import path from 'node:path';

import type { DaemonCompletionEvent, ProcSpec, UnitSnapshot } from './protocol';
import { daemonStorePath } from './paths';

/** 持久化单位记录 */
export interface StoredUnit {
	snapshot: UnitSnapshot;
	proc?: ProcSpec;
	moduleState?: unknown;
	/** 尚未回执的完成事件 */
	pendingCompletions?: DaemonCompletionEvent[];
}

/** 存储文件结构 */
interface StoreFile {
	meta: Record<string, string>;
	units: StoredUnit[];
}

/** 解析出的存储 */
export interface DaemonStore {
	loadUnits(): StoredUnit[];
	saveUnit(unit: StoredUnit): void;
	deleteUnit(id: string): void;
	getMeta(key: string): string | undefined;
	setMeta(key: string, value: string): void;
	close(): void;
}

/** 判断是否为单位快照（字段级最小校验） */
function isUnitSnapshot(value: unknown): value is UnitSnapshot {
	if (typeof value !== 'object' || value === null) return false;
	const record = value as Record<string, unknown>;
	return (
		typeof record.id === 'string' &&
		typeof record.kind === 'string' &&
		typeof record.key === 'string' &&
		typeof record.generation === 'string' &&
		typeof record.state === 'string' &&
		Array.isArray(record.pids) &&
		typeof record.createdAt === 'number' &&
		typeof record.startedAt === 'number' &&
		typeof record.policy === 'object' &&
		record.policy !== null &&
		typeof record.scope === 'object' &&
		record.scope !== null
	);
}

/** 判断是否为持久化单位 */
function isStoredUnit(value: unknown): value is StoredUnit {
	if (typeof value !== 'object' || value === null) return false;
	const record = value as Record<string, unknown>;
	return isUnitSnapshot(record.snapshot);
}

/** 读取存储文件 */
function readStoreFile(file: string): StoreFile {
	try {
		const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
		if (typeof parsed !== 'object' || parsed === null) return { meta: {}, units: [] };
		const record = parsed as Record<string, unknown>;
		const units = Array.isArray(record.units) ? record.units.filter(isStoredUnit) : [];
		const meta: Record<string, string> = {};
		if (typeof record.meta === 'object' && record.meta !== null) {
			for (const [key, value] of Object.entries(record.meta)) {
				if (typeof value === 'string') meta[key] = value;
			}
		}
		return { meta, units };
	} catch {
		return { meta: {}, units: [] };
	}
}

/**
 * 打开存储。
 * @param dir 运行时目录
 * @returns 存储句柄
 */
export function openDaemonStore(dir: string): DaemonStore {
	fs.mkdirSync(dir, { recursive: true });
	const file = daemonStorePath(dir);
	const state = readStoreFile(file);
	const byId = new Map<string, StoredUnit>();
	for (const unit of state.units) byId.set(unit.snapshot.id, unit);
	let closed = false;

	/** 原子落盘 */
	const flush = (): void => {
		if (closed) return;
		const payload: StoreFile = { meta: state.meta, units: [...byId.values()] };
		const temp = `${file}.${process.pid}.tmp`;
		try {
			fs.writeFileSync(temp, JSON.stringify(payload), 'utf8');
			fs.renameSync(temp, file);
		} catch {
			try {
				fs.rmSync(temp, { force: true });
			} catch {
				// 临时文件清理失败不影响后续写入。
			}
		}
	};

	return {
		loadUnits: () => [...byId.values()].map((unit) => ({ ...unit })),
		saveUnit: (unit: StoredUnit) => {
			byId.set(unit.snapshot.id, unit);
			flush();
		},
		deleteUnit: (id: string) => {
			if (!byId.delete(id)) return;
			flush();
		},
		getMeta: (key: string) => state.meta[key],
		setMeta: (key: string, value: string) => {
			state.meta[key] = value;
			flush();
		},
		close: () => {
			closed = true;
		},
	};
}

/** 清理单位日志目录 */
export function removeUnitLogDir(dir: string, unitId: string): void {
	try {
		fs.rmSync(path.join(dir, 'units', unitId), { recursive: true, force: true });
	} catch {
		// 日志清理失败不影响单位生命周期。
	}
}
