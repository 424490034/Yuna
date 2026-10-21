/**
 * presenceCore 单测 — 客户端在场标记。
 *
 * 覆盖：标记登记后可判定有客户端在场；进程死亡后判定为无客户端；
 * 失效标记被清理；非标记文件被忽略。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
	hasLiveDaemonPresence,
	isProcessAlive,
	pruneDeadDaemonPresence,
	presenceDir,
	registerDaemonPresence,
} from '../presenceCore';

describe('presenceCore 在场标记', () => {
	let runtimeDir: string;

	beforeEach(() => {
		runtimeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-presence-'));
	});

	afterEach(() => {
		fs.rmSync(runtimeDir, { recursive: true, force: true });
	});

	it('登记后判定为有客户端在场', () => {
		const handle = registerDaemonPresence(runtimeDir);
		expect(hasLiveDaemonPresence(runtimeDir)).toBe(true);
		handle.close();
	});

	it('关闭登记后标记被移除（但在场判定看进程存活）', () => {
		const handle = registerDaemonPresence(runtimeDir);
		const file = path.join(presenceDir(runtimeDir), fs.readdirSync(presenceDir(runtimeDir))[0]);
		expect(fs.existsSync(file)).toBe(true);
		handle.close();
		expect(fs.existsSync(file)).toBe(false);
	});

	it('进程死亡后判定为无客户端在场', () => {
		const dir = presenceDir(runtimeDir);
		fs.mkdirSync(dir, { recursive: true });
		// info 写入一个已退出进程的 pid（当前进程已结束才判定失效，故用极大 pid 触发 ESRCH）
		fs.writeFileSync(path.join(dir, 'dead.json'), JSON.stringify({ pid: 0x7ffffffe }), 'utf8');
		expect(isProcessAlive(0x7ffffffe)).toBe(false);
		expect(hasLiveDaemonPresence(runtimeDir)).toBe(false);
	});

	it('清理失效标记', () => {
		const dir = presenceDir(runtimeDir);
		fs.mkdirSync(dir, { recursive: true });
		fs.writeFileSync(path.join(dir, 'dead.json'), JSON.stringify({ pid: 0x7ffffffe }), 'utf8');
		pruneDeadDaemonPresence(runtimeDir);
		expect(fs.existsSync(path.join(dir, 'dead.json'))).toBe(false);
	});

	it('忽略非标记文件', () => {
		const dir = presenceDir(runtimeDir);
		fs.mkdirSync(dir, { recursive: true });
		fs.writeFileSync(path.join(dir, 'notes.txt'), 'x', 'utf8');
		expect(hasLiveDaemonPresence(runtimeDir)).toBe(false);
	});
});
