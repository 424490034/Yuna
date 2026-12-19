/**
 * blobTtlCore 测试 — 引用内容 TTL 服务窗口（TDD，WS-AB AB3）。
 *
 * 覆盖：TTL 内可取、过期清扫、活跃引用续期、清扫失败计数。
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { BLOB_STORE_DIR_NAME, BlobRegistry } from '../blobRegistryCore';
import { BlobTtlService, DEFAULT_BLOB_TTL_MS } from '../blobTtlCore';

/** 每例独立的临时目录 */
let root: string;

beforeEach(() => {
	root = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-blob-ttl-'));
});

afterEach(() => {
	fs.rmSync(root, { recursive: true, force: true });
});

/** 构造 registry 与注入时钟的 TTL 服务（时钟与落盘 mtime 同基准，便于相对推进） */
function makeFixture(ttlMs: number): {
	registry: BlobRegistry;
	service: BlobTtlService;
	now: () => number;
	setNow: (offsetMs: number) => void;
} {
	const base = Date.now();
	let current = base;
	const registry = new BlobRegistry({ dir: path.join(root, BLOB_STORE_DIR_NAME) });
	const service = new BlobTtlService({ registry, ttlMs, now: () => current });
	return {
		registry,
		service,
		now: () => current,
		// info 以基准时间为原点推进（offset 毫秒），与落盘 mtime 同口径可比
		setNow: (offsetMs: number) => {
			current = base + offsetMs;
		},
	};
}

describe('BlobTtlService（AB3）', () => {
	it('缺省 TTL 为 7 天', () => {
		expect(DEFAULT_BLOB_TTL_MS).toBe(7 * 24 * 60 * 60 * 1000);
	});

	it('TTL 内内容可取', () => {
		const { registry, service } = makeFixture(60_000);
		const put = registry.putBytes(Buffer.from('fresh', 'utf8'));
		if (!put) {
			throw new Error('blob 写入失败');
		}
		service.touch(put.hash);
		expect(registry.get(put.hash)?.toString('utf8')).toBe('fresh');
	});

	it('超过 TTL 后被清扫删除', () => {
		const { registry, service, setNow } = makeFixture(60_000);
		const put = registry.putBytes(Buffer.from('stale', 'utf8'));
		if (!put) {
			throw new Error('blob 写入失败');
		}
		setNow(61_000);
		const report = service.sweep();
		expect(report.deleted).toBe(1);
		expect(report.failed).toBe(0);
		expect(registry.has(put.hash)).toBe(false);
	});

	it('TTL 内清扫不删除', () => {
		const { registry, service, setNow } = makeFixture(60_000);
		registry.putBytes(Buffer.from('kept', 'utf8'));
		setNow(30_000);
		const report = service.sweep();
		expect(report.deleted).toBe(0);
		expect(registry.listHashes()).toHaveLength(1);
	});

	it('活跃引用续期：touch 后不随原窗口过期', () => {
		const { registry, service, setNow } = makeFixture(60_000);
		const put = registry.putBytes(Buffer.from('active', 'utf8'));
		if (!put) {
			throw new Error('blob 写入失败');
		}
		// info 推进半个窗口后续期，再推进完整窗口：续期起点起算未过期
		setNow(30_000);
		service.touch(put.hash);
		setNow(89_000);
		expect(service.expireDue()).toHaveLength(0);
		expect(registry.has(put.hash)).toBe(true);
		setNow(91_000);
		expect(service.expireDue()).toEqual([put.hash]);
	});

	it('过期判定与清扫分离（expireDue 纯判定不删文件）', () => {
		const { registry, service, setNow } = makeFixture(60_000);
		const put = registry.putBytes(Buffer.from('judge', 'utf8'));
		if (!put) {
			throw new Error('blob 写入失败');
		}
		setNow(120_000);
		expect(service.expireDue()).toEqual([put.hash]);
		expect(registry.has(put.hash)).toBe(true);
	});

	it('缺省时钟走真实时间（mtime 语义）', () => {
		const registry = new BlobRegistry({ dir: path.join(root, BLOB_STORE_DIR_NAME) });
		const service = new BlobTtlService({ registry, ttlMs: 60_000 });
		registry.putBytes(Buffer.from('real', 'utf8'));
		// info 刚写入即清扫：mtime 未过期，零删除
		const report = service.sweep();
		expect(report.deleted).toBe(0);
		expect(registry.listHashes()).toHaveLength(1);
	});

	it('删除失败计入 failed 不中断清扫', () => {
		const { registry, service, setNow } = makeFixture(60_000);
		const put = registry.putBytes(Buffer.from('locked', 'utf8'));
		if (!put) {
			throw new Error('blob 写入失败');
		}
		setNow(61_000);
		// info 模拟删除失败：blob 路径替换为非空目录（非递归删除必失败）
		fs.rmSync(put.path);
		fs.mkdirSync(put.path);
		fs.writeFileSync(path.join(put.path, 'keep.txt'), 'x', 'utf8');
		const report = service.sweep();
		expect(report.failed).toBe(1);
		expect(report.deleted).toBe(0);
		fs.rmSync(put.path, { recursive: true, force: true });
	});
});
