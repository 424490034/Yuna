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
	pruneDeadDaemonRuntimeDirs,
	presenceDir,
	readLiveDaemonLeasePid,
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

describe('presenceCore 守护域目录回收', () => {
  let stateDir: string;
  let daemonsRoot: string;
  let currentDir: string;

  beforeEach(() => {
    stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-daemon-prune-'));
    daemonsRoot = path.join(stateDir, 'run', 'daemons');
    currentDir = path.join(daemonsRoot, 'a'.repeat(16));
    fs.mkdirSync(currentDir, { recursive: true });
  });

  afterEach(() => {
    fs.rmSync(stateDir, { recursive: true, force: true });
  });

  it('删除超过宽限期且无主的兄弟作用域目录', () => {
    const deadDir = path.join(daemonsRoot, 'b'.repeat(16));
    fs.mkdirSync(deadDir, { recursive: true });
    fs.utimesSync(deadDir, new Date(0), new Date(0));

    pruneDeadDaemonRuntimeDirs(currentDir);

    expect(fs.existsSync(deadDir)).toBe(false);
  });

  it('始终保留当前作用域目录', () => {
    fs.utimesSync(currentDir, new Date(0), new Date(0));

    pruneDeadDaemonRuntimeDirs(currentDir);

    expect(fs.existsSync(currentDir)).toBe(true);
  });

  it('租约仍存活的目录不回收', () => {
    const liveDir = path.join(daemonsRoot, 'c'.repeat(16));
    fs.mkdirSync(liveDir, { recursive: true });
    fs.writeFileSync(path.join(liveDir, 'lease'), JSON.stringify({ pid: process.pid }), 'utf8');
    fs.utimesSync(liveDir, new Date(0), new Date(0));

    expect(readLiveDaemonLeasePid(liveDir)).toBe(process.pid);
    pruneDeadDaemonRuntimeDirs(currentDir);

    expect(fs.existsSync(liveDir)).toBe(true);
  });

  it('宽限期内的目录不回收', () => {
    const freshDir = path.join(daemonsRoot, 'd'.repeat(16));
    fs.mkdirSync(freshDir, { recursive: true });

    pruneDeadDaemonRuntimeDirs(currentDir);

    expect(fs.existsSync(freshDir)).toBe(true);
  });

  it('非作用域容器与非法目录名不回收', () => {
    const foreignRoot = path.join(stateDir, 'run', 'other');
    const foreignDir = path.join(foreignRoot, 'e'.repeat(16));
    fs.mkdirSync(foreignDir, { recursive: true });
    fs.utimesSync(foreignDir, new Date(0), new Date(0));
    const nonScopeDir = path.join(daemonsRoot, 'not-a-scope-key');
    fs.mkdirSync(nonScopeDir, { recursive: true });
    fs.utimesSync(nonScopeDir, new Date(0), new Date(0));
    const foreignCurrent = path.join(foreignRoot, 'f'.repeat(16));
    fs.mkdirSync(foreignCurrent, { recursive: true });

    pruneDeadDaemonRuntimeDirs(foreignCurrent);
    pruneDeadDaemonRuntimeDirs(currentDir);

    expect(fs.existsSync(foreignDir)).toBe(true);
    expect(fs.existsSync(nonScopeDir)).toBe(true);
  });
});
