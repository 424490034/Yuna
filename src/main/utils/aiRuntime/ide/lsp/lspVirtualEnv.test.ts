/**
 * @jest-environment node
 */
// info 虚拟环境注入用例涉及真实子进程环境读取，须用 node 环境
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { buildVirtualEnvOverlay, resolveVirtualEnvDir } from './lspVirtualEnv';
import { LspServerProcess } from './lspServerProcess';

/** 延时指定毫秒 */
function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => {
		setTimeout(resolve, ms);
	});
}

/** 轮询等待条件成立，超时抛错 */
async function waitFor(predicate: () => boolean, timeoutMs = 5_000): Promise<void> {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		if (predicate()) {
			return;
		}
		await sleep(20);
	}
	throw new Error('waitFor 超时');
}

/** 在目录下写入虚拟环境标记文件 */
function writePyvenvCfg(venvDir: string): void {
	fs.mkdirSync(venvDir, { recursive: true });
	fs.writeFileSync(path.join(venvDir, 'pyvenv.cfg'), 'home = /usr/bin\n', 'utf-8');
}

describe('Python 虚拟环境激活覆盖', () => {
	let root = '';

	beforeEach(() => {
		root = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-lsp-venv-'));
	});

	afterEach(() => {
		fs.rmSync(root, { recursive: true, force: true });
	});

	it('优先识别 .venv 并生成 VIRTUAL_ENV 与前置 PATH', () => {
		writePyvenvCfg(path.join(root, '.venv'));
		expect(resolveVirtualEnvDir(root)).toBe(path.join(root, '.venv'));
		const overlay = buildVirtualEnvOverlay(root, { platform: 'linux', pathValue: '/usr/bin' });
		expect(overlay).toEqual({
			VIRTUAL_ENV: path.join(root, '.venv'),
			PATH: `${path.join(root, '.venv', 'bin')}:/usr/bin`,
		});
	});

	it('缺少 .venv 时回退到 venv，Windows 使用 Scripts 目录', () => {
		writePyvenvCfg(path.join(root, 'venv'));
		const overlay = buildVirtualEnvOverlay(root, { platform: 'win32', pathValue: 'C:\\Windows' });
		expect(overlay?.VIRTUAL_ENV).toBe(path.join(root, 'venv'));
		expect(overlay?.PATH.startsWith(path.join(root, 'venv', 'Scripts'))).toBe(true);
		expect(overlay?.PATH.endsWith('C:\\Windows')).toBe(true);
	});

	it('无 pyvenv.cfg 时不注入环境变量', () => {
		fs.mkdirSync(path.join(root, '.venv'), { recursive: true });
		expect(resolveVirtualEnvDir(root)).toBeUndefined();
		expect(buildVirtualEnvOverlay(root, { platform: 'linux', pathValue: '' })).toBeUndefined();
	});

	it('父 PATH 为空时仅前置虚拟环境目录', () => {
		writePyvenvCfg(path.join(root, '.venv'));
		const overlay = buildVirtualEnvOverlay(root, { platform: 'linux', pathValue: '' });
		expect(overlay?.PATH).toBe(path.join(root, '.venv', 'bin'));
	});
});

describe('语言服务器子进程注入虚拟环境', () => {
	it('spawn 环境携带项目虚拟环境变量', async () => {
		const root = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-lsp-venv-spawn-'));
		writePyvenvCfg(path.join(root, '.venv'));
		const marker = path.join(root, 'env.json');
		const script = [
			"const fs = require('node:fs');",
			`fs.writeFileSync(${JSON.stringify(marker)}, JSON.stringify({ venv: process.env.VIRTUAL_ENV, path: process.env.PATH }));`,
			'process.exit(0);',
		].join('\n');
		const proc = new LspServerProcess(
			{ serverId: 'venv-probe', command: process.execPath, args: ['-e', script], cwd: root, idleTimeoutMs: 60_000 },
		);
		try {
			await waitFor(() => fs.existsSync(marker));
			const recorded = JSON.parse(fs.readFileSync(marker, 'utf-8')) as { venv?: string; path?: string };
			expect(recorded.venv).toBe(path.join(root, '.venv'));
			expect(recorded.path?.startsWith(path.join(root, '.venv', process.platform === 'win32' ? 'Scripts' : 'bin'))).toBe(
				true,
			);
		} finally {
			await proc.terminate();
			fs.rmSync(root, { recursive: true, force: true });
		}
	});
});
