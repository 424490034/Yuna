// info 状态目录锁单测：存活持有者拒绝、陈旧锁自动接管、只删自己的锁

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { acquireStateDirLock } from './storeLock';

describe('状态目录独占锁', () => {
	let dir: string;

	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), 'sa-lock-'));
	});

	afterEach(() => {
		rmSync(dir, { recursive: true, force: true });
	});

	it('无锁时可获取，释放后锁文件消失', () => {
		const release = acquireStateDirLock(dir);
		expect(() => readFileSync(join(dir, 'state.lock'))).not.toThrow();
		release();
		expect(() => readFileSync(join(dir, 'state.lock'))).toThrow();
	});

	it('存活持有者存在时拒绝（同进程重复获取）', () => {
		const release = acquireStateDirLock(dir);
		// info 自己持有的锁视为存活，第二次获取必须失败
		expect(() => acquireStateDirLock(dir)).toThrow(/已被占用/);
		release();
	});

	it('持有者进程已退出时自动接管陈旧锁', () => {
		// info 写入一个不存在的进程号模拟被强杀的残留锁
		writeFileSync(join(dir, 'state.lock'), '999999');
		const release = acquireStateDirLock(dir);
		expect(Number(readFileSync(join(dir, 'state.lock'), 'utf8'))).toBe(process.pid);
		release();
	});

	it('释放时只删自己的锁，不误删他人接管的锁', () => {
		const release = acquireStateDirLock(dir);
		// info 模拟锁被其他进程接管
		writeFileSync(join(dir, 'state.lock'), '999998');
		release();
		expect(readFileSync(join(dir, 'state.lock'), 'utf8')).toBe('999998');
	});

	it('锁内容不可解析时按存活处理（保守不抢占）', () => {
		writeFileSync(join(dir, 'state.lock'), 'not-a-pid');
		expect(() => acquireStateDirLock(dir)).toThrow(/已被占用/);
	});
});
