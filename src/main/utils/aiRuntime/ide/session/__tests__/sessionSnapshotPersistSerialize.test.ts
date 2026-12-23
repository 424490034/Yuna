/**
 * 会话快照持久化 serialize 投影钩子测试：
 * - 提供钩子时，落盘载荷（sync/async）都经投影转换（剥离大字段语义）；
 * - 内存传入值不受投影影响（引用不变）；
 * - 未提供钩子时行为与旧版一致（全量落盘）。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
	createSessionSnapshotPersist,
	resolveSessionSnapshotPersistMode,
} from '../sessionSnapshotPersistCore';

/** 组装临时 atomic 持久化器 */
function makePersist(serialize?: (value: { name: string; blob?: string }) => unknown) {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snap-persist-'));
	const file = path.join(dir, 'snapshot.json');
	return {
		file,
		cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
		persist: createSessionSnapshotPersist<{ name: string; blob?: string }>({
			mode: 'atomic',
			resolveFile: () => file,
			debounceMs: 5,
			legacyPersist: () => undefined,
			...(serialize ? { serialize } : {}),
		}),
	};
}

/** 读取落盘文件 JSON */
function readFileJson(file: string): { savedAt: number; payload: { name: string; blob?: string } } {
	return JSON.parse(fs.readFileSync(file, 'utf8')) as {
		savedAt: number;
		payload: { name: string; blob?: string };
	};
}

describe('createSessionSnapshotPersist serialize 投影', () => {
	it('防抖到期后异步落盘经投影（blob 被剥离）', async () => {
		const { file, cleanup, persist } = makePersist((v) => ({ name: v.name }));
		persist.push({ name: 'a', blob: 'x'.repeat(1000) });
		await persist.flushAsync();
		const payload = readFileJson(file).payload;
		expect(payload.name).toBe('a');
		expect(payload.blob).toBeUndefined();
		cleanup();
	});

	it('flush 同步落盘同样经投影', () => {
		const { file, cleanup, persist } = makePersist((v) => ({ name: v.name }));
		persist.push({ name: 'b', blob: 'y' });
		persist.flush();
		const payload = readFileJson(file).payload;
		expect(payload.name).toBe('b');
		expect(payload.blob).toBeUndefined();
		cleanup();
	});

	it('投影不影响调用方原对象', () => {
		const { cleanup, persist } = makePersist((v) => ({ name: v.name }));
		const value = { name: 'c', blob: 'keep' };
		persist.push(value);
		persist.flush();
		expect(value.blob).toBe('keep');
		cleanup();
	});

	it('未提供投影时全量落盘（向后兼容）', async () => {
		const { file, cleanup, persist } = makePersist(undefined);
		persist.push({ name: 'd', blob: 'full' });
		await persist.flushAsync();
		const payload = readFileJson(file).payload;
		expect(payload.blob).toBe('full');
		cleanup();
	});

	it('默认模式解析：生产为 atomic，测试环境回退 legacy', () => {
		expect(resolveSessionSnapshotPersistMode({})).toBe('atomic');
		expect(resolveSessionSnapshotPersistMode({ JEST_WORKER_ID: '1' })).toBe('legacy');
		expect(resolveSessionSnapshotPersistMode({ YUNA_SESSION_SNAPSHOT_PERSIST: 'legacy' })).toBe('legacy');
	});
});