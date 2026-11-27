/**
 * daemonClientSpawnCwd — 守护进程在运行时目录启动，避免 Windows 下占用项目目录。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createDaemonClient, resolveClientRuntimeDir } from '../daemonClient';

/**
 * 等待文件写入并读出内容。
 * @param file 目标文件
 * @param timeoutMs 等待上限
 * @returns 文件内容
 */
async function readWhenReady(file: string, timeoutMs = 8_000): Promise<string> {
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

describe('守护进程启动目录', () => {
	it('子进程 cwd 指向运行时目录而非项目目录', async () => {
		// 模拟项目目录
		const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-daemon-cwd-'));
		// 作用域运行时目录
		const runtimeDir = resolveClientRuntimeDir(projectDir, projectDir);
		fs.mkdirSync(runtimeDir, { recursive: true });
		// cwd 记录文件
		const marker = path.join(runtimeDir, 'cwd-marker.txt');
		// 替身守护进程脚本：把自身 cwd 写入运行时目录后退出
		const script = path.join(projectDir, 'broker.js');
		fs.writeFileSync(
			script,
			[
				"const fs = require('node:fs');",
				"const path = require('node:path');",
				'const dir = process.env.YUNA_DAEMON_RUNTIME_DIR;',
				"fs.writeFileSync(path.join(dir, 'cwd-marker.txt'), process.cwd());",
				'process.exit(0);',
			].join('\n'),
			'utf8',
		);
		// 守护进程客户端
		const client = await createDaemonClient({
			userDataDir: projectDir,
			projectDir,
			brokerScriptPath: script,
			connectTimeoutMs: 400,
		});
		try {
			await expect(client.request({ op: 'ping' })).rejects.toThrow('failed to reach the daemon broker');
			// 子进程记录的 cwd
			const recorded = await readWhenReady(marker);
			expect(fs.realpathSync(recorded.trim())).toBe(fs.realpathSync(runtimeDir));
		} finally {
			client.close();
			// 子进程尚未完全退出时可能无法立即删除，保留临时目录交由系统回收
			try {
				fs.rmSync(projectDir, { recursive: true, force: true });
			} catch {
				// 忽略清理失败：临时目录无副作用
			}
		}
	});

	it.skip('真实 Windows 常驻进程不占用项目目录（需实机验收）', () => {
		// 该场景依赖真实 Electron 进程在 Windows 上的目录句柄占用，自动化环境无法稳定复现。
		// 实机验收方法：启动应用拉起守护进程 → 确认守护进程 cwd 位于 <userData>/run/daemons/<scopeKey> →
		// 在项目目录执行重命名或删除：成功即通过，失败说明仍有常驻进程占用项目目录。
		expect(process.platform).toBeDefined();
	});
});
