/**
 * spawnCwd — 守护进程首次拉起与换届重启都以运行时目录为工作目录。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createUnifiedDaemonClient } from '../client';
import { startUnifiedDaemon } from '../server';

/** 默认等待上限（毫秒） */
const READY_TIMEOUT_MS = 8_000;

/**
 * 等待文件写入后读出内容。
 * @param file 目标文件
 * @param timeoutMs 等待上限
 * @returns 文件内容
 */
async function readWhenReady(file: string, timeoutMs = READY_TIMEOUT_MS): Promise<string> {
	// 等待截止时刻
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8');
		await new Promise<void>((resolve) => {
			setTimeout(resolve, 25);
		});
	}
	throw new Error(`marker file was not written: ${file}`);
}

/**
 * 写入记录自身工作目录的替身脚本（真实子进程）。
 * @param scriptPath 脚本路径
 * @param markerPath 工作目录写入位置
 */
function writeCwdRecorder(scriptPath: string, markerPath: string): void {
	// 替身脚本：把 process.cwd() 写入标记文件后退出
	const source = [
		"const fs = require('node:fs');",
		`fs.writeFileSync(${JSON.stringify(markerPath)}, process.cwd());`,
		'process.exit(0);',
	].join('\n');
	fs.writeFileSync(scriptPath, source, 'utf8');
}

/**
 * 清理临时目录。
 * @param dir 目标目录
 */
function removeDir(dir: string): void {
	try {
		fs.rmSync(dir, { recursive: true, force: true });
	} catch {
		// 子进程尚未完全退出时可能无法立即删除，保留临时目录交由系统回收。
	}
}

describe('统一守护进程启动目录', () => {
	it('首次拉起子进程以运行时目录为工作目录', async () => {
		// 运行时目录（与项目目录分离）
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-unified-cwd-'));
		// 工作目录记录文件
		const marker = path.join(dir, 'client-cwd.txt');
		// 替身守护进程脚本
		const script = path.join(dir, 'client-stand-in.cjs');
		writeCwdRecorder(script, marker);
		// 指定 exe 的客户端会在拨号失败后拉起替身进程
		const client = createUnifiedDaemonClient({
			dir,
			build: '1.0.0+1',
			exe: [process.execPath, script],
			connectTimeoutMs: 600,
		});
		try {
			await expect(client.request({ op: 'ping' })).rejects.toThrow('failed to reach daemon');
			// 替身进程记录的工作目录
			const recorded = await readWhenReady(marker);
			expect(fs.realpathSync(recorded.trim())).toBe(fs.realpathSync(dir));
		} finally {
			client.close();
			removeDir(dir);
		}
	});

	it('换届重启子进程以运行时目录为工作目录', async () => {
		// 运行时目录（与项目目录分离）
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-unified-reexec-'));
		// 工作目录记录文件
		const marker = path.join(dir, 'reexec-cwd.txt');
		// 替身重启进程脚本
		const script = path.join(dir, 'reexec-stand-in.cjs');
		writeCwdRecorder(script, marker);
		// 旧构建的守护进程
		const started = await startUnifiedDaemon({ dir, build: '1.0.0+1' });
		if (!started) throw new Error('daemon did not start');
		// 守护进程运行期
		const running = started.run();
		// 更高构建的客户端会触发换届
		const client = createUnifiedDaemonClient({
			dir,
			build: '2.0.0+2',
			exe: [process.execPath, script],
			connectTimeoutMs: 2_000,
		});
		try {
			try {
				await client.request({ op: 'ping' });
			} catch {
				// 换届可能先于 ping 响应生效，结果不影响工作目录断言。
			}
			// 换届进程记录的工作目录
			const recorded = await readWhenReady(marker);
			expect(fs.realpathSync(recorded.trim())).toBe(fs.realpathSync(dir));
			await running;
		} finally {
			client.close();
			removeDir(dir);
		}
	});

	it('拉起失败只降级不阻断启动流程', async () => {
		// 运行时目录
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-unified-degrade-'));
		// 客户端诊断日志
		const logs: string[] = [];
		// 指向不存在的可执行文件，触发子进程拉起失败
		const client = createUnifiedDaemonClient({
			dir,
			build: '1.0.0+1',
			exe: [path.join(dir, 'missing-daemon-binary')],
			connectTimeoutMs: 600,
			log: (message) => logs.push(message),
		});
		try {
			await expect(client.request({ op: 'ping' })).rejects.toThrow('failed to reach daemon');
			expect(logs.some((line) => line.includes('failed to spawn daemon'))).toBe(true);
		} finally {
			client.close();
			removeDir(dir);
		}
	});

	it.skip('真实 Windows 常驻进程不占用项目目录（需实机验收）', () => {
		// 该场景依赖真实 Electron 进程在 Windows 上的目录句柄占用，自动化环境无法稳定复现。
		// 实机验收方法：启动应用拉起守护进程 → 确认守护进程工作目录位于用户数据运行时目录 →
		// 在项目目录执行重命名或删除：成功即通过，失败说明仍有常驻进程占用项目目录。
		expect(process.platform).toBeDefined();
	});
});
