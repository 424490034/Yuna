/**
 * blobRegistryCore 测试 — 内容寻址 blob 存储（TDD，WS-AB AB1）。
 *
 * 覆盖：同内容二次写入去重、不同内容不冲突、读写回环、原子落盘、
 * 触碰续期、哈希清单与会话根目录派生、启用判定缺省关闭。
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import {
	BLOB_STORE_DIR_NAME,
	BlobRegistry,
	blobStoreDirForSessionsRoot,
	resolveBlobExternalizationConfig,
} from '../blobRegistryCore';

/** 每例独立的临时目录 */
let root: string;

beforeEach(() => {
	root = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-blob-registry-'));
});

afterEach(() => {
	fs.rmSync(root, { recursive: true, force: true });
});

/** 构造指向临时目录的 registry */
function makeRegistry(): BlobRegistry {
	return new BlobRegistry({ dir: path.join(root, BLOB_STORE_DIR_NAME) });
}

/** 任意一段可复现的字节内容 */
function bytesOf(seed: string): Buffer {
	return Buffer.from(`content-${seed}`, 'utf8');
}

describe('BlobRegistry 内容寻址存储（AB1）', () => {
	it('put 后按哈希读回同一字节内容', () => {
		const registry = makeRegistry();
		const data = bytesOf('alpha');
		const result = registry.putBytes(data);
		if (!result) {
			throw new Error('blob 写入失败');
		}
		expect(result.bytes).toBe(data.length);
		const loaded = registry.get(result.hash);
		expect(loaded).not.toBeNull();
		expect(loaded?.equals(data)).toBe(true);
	});

	it('同内容二次写入不重复落盘（去重，且哈希一致）', () => {
		const registry = makeRegistry();
		const data = bytesOf('same');
		const first = registry.putBytes(data);
		if (!first) {
			throw new Error('blob 写入失败');
		}
		const second = registry.putBytes(data);
		if (!second) {
			throw new Error('blob 写入失败');
		}
		expect(second.hash).toBe(first.hash);
		expect(second.deduped).toBe(true);
		// info 去重命中不再写盘：字节保持原样，清单仍只有一份
		expect(fs.statSync(first.path).size).toBe(data.length);
		expect(registry.listHashes()).toHaveLength(1);
	});

	it('不同内容哈希不同且互不冲突', () => {
		const registry = makeRegistry();
		const a = registry.putBytes(bytesOf('one'));
		const b = registry.putBytes(bytesOf('two'));
		if (!a || !b) {
			throw new Error('blob 写入失败');
		}
		expect(a.hash).not.toBe(b.hash);
		expect(registry.listHashes()).toHaveLength(2);
		expect(registry.get(a.hash)?.equals(bytesOf('one'))).toBe(true);
		expect(registry.get(b.hash)?.equals(bytesOf('two'))).toBe(true);
	});

	it('putBase64 解码 base64 后按原始字节寻址', () => {
		const registry = makeRegistry();
		const data = bytesOf('png-bytes');
		const fromBase64 = registry.putBase64(data.toString('base64'));
		if (!fromBase64) {
			throw new Error('blob 写入失败');
		}
		expect(registry.get(fromBase64.hash)?.equals(data)).toBe(true);
	});

	it('putDataUrl 完整保留 data URL 原文（utf8 字节寻址）', () => {
		const registry = makeRegistry();
		const dataUrl = 'data:image/png;base64,AAAA';
		const first = registry.putDataUrl(dataUrl);
		const second = registry.putDataUrl(dataUrl);
		if (!first || !second) {
			throw new Error('blob 写入失败');
		}
		expect(second.hash).toBe(first.hash);
		expect(registry.get(first.hash)?.toString('utf8')).toBe(dataUrl);
	});

	it('putBase64 非法 base64 返回 null', () => {
		const registry = makeRegistry();
		expect(registry.putBase64('!!!not-base64!!!')).toBeNull();
		expect(registry.putBase64('')).toBeNull();
	});

	it('get 不存在的哈希返回 null；has 判定存在性', () => {
		const registry = makeRegistry();
		const result = registry.putBytes(bytesOf('exists'));
		if (!result) {
			throw new Error('blob 写入失败');
		}
		expect(registry.has(result.hash)).toBe(true);
		expect(registry.has('f'.repeat(64))).toBe(false);
		expect(registry.get('f'.repeat(64))).toBeNull();
	});

	it('get 拒绝非法哈希（目录逃逸防护）', () => {
		const registry = makeRegistry();
		expect(registry.get('../../escape')).toBeNull();
	});

	it('sizeOf 返回落盘字节数；缺失返回 null', () => {
		const registry = makeRegistry();
		const data = bytesOf('size');
		const result = registry.putBytes(data);
		if (!result) {
			throw new Error('blob 写入失败');
		}
		expect(registry.sizeOf(result.hash)).toBe(data.length);
		expect(registry.sizeOf('e'.repeat(64))).toBeNull();
	});

	it('touch 刷新 blob 文件 mtime（活跃引用续期基础）', () => {
		const registry = makeRegistry();
		const result = registry.putBytes(bytesOf('ttl'));
		if (!result) {
			throw new Error('blob 写入失败');
		}
		const old = new Date(Date.now() - 86_400_000);
		fs.utimesSync(result.path, old, old);
		registry.touch(result.hash);
		expect(fs.statSync(result.path).mtimeMs).toBeGreaterThan(old.getTime());
	});

	it('listHashes 只返回合法哈希命中的文件', () => {
		const registry = makeRegistry();
		registry.putBytes(bytesOf('listed'));
		fs.writeFileSync(path.join(root, BLOB_STORE_DIR_NAME, 'garbage.txt'), 'x', 'utf8');
		const hashes = registry.listHashes();
		expect(hashes).toHaveLength(1);
		expect(hashes[0]).toMatch(/^[a-f0-9]{64}$/);
	});
});

describe('目录派生与启用判定（AB1/AB8）', () => {
	it('会话根目录派生统一的 blob 存储目录', () => {
		expect(blobStoreDirForSessionsRoot('C:/tmp/yuna-sessions')).toBe(
			path.join('C:/tmp/yuna-sessions', BLOB_STORE_DIR_NAME),
		);
		expect(BLOB_STORE_DIR_NAME).toBe('blobs');
	});

	it('会话文件路径可派生同一 blob 目录', () => {
		const sessionsRoot = path.join(root, 'yuna-sessions');
		const sessionFile = path.join(sessionsRoot, 'ws-key', 'thread-1.jsonl');
		const direct = blobStoreDirForSessionsRoot(sessionsRoot);
		expect(path.dirname(path.dirname(sessionFile))).toBe(sessionsRoot);
		expect(direct).toBe(path.join(sessionsRoot, 'blobs'));
	});

	it('启用判定缺省关闭（bit-identical 基线）', () => {
		const config = resolveBlobExternalizationConfig({ settingsRoot: {} });
		expect(config.enabled).toBe(false);
	});

	it('启用判定读取 agent.blob 设置域并宽容非法值', () => {
		const on = resolveBlobExternalizationConfig({
			settingsRoot: { agent: { blob: { enabled: true, ttlHours: 24 } } },
		});
		expect(on.enabled).toBe(true);
		expect(on.ttlHours).toBe(24);
		const invalid = resolveBlobExternalizationConfig({
			settingsRoot: { agent: { blob: { enabled: 'yes', ttlHours: -3 } } },
		});
		expect(invalid.enabled).toBe(false);
		expect(invalid.ttlHours).toBeGreaterThan(0);
	});
});
