/**
 * @jest-environment node
 */
// info L12 LSP 端到端：真实 stdio 服务器 + 拉取诊断 + 动态注册的 watched-files
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { ScopedLspServerConfig } from '../plugins/pluginLspTypes';
import { LspLanguageService } from '../lsp/lspLanguageService';

/** 夹具服务器路径 */
const FIXTURE = path.join(__dirname, 'fixtures', 'lspPullWatcherServer.mjs');

/** 等待条件成立 */
async function waitFor<T>(
	probe: () => Promise<T>,
	done: (value: T) => boolean,
	timeoutMs: number,
): Promise<T> {
	const deadline = Date.now() + timeoutMs;
	let last = await probe();
	while (!done(last) && Date.now() < deadline) {
		await new Promise((resolve) => setTimeout(resolve, 100));
		last = await probe();
	}
	return last;
}

describe('L12 LSP 拉取诊断与文件监听', () => {
	it('真实服务器返回拉取诊断，外部文件变更经 watcher 通知后诊断更新', async () => {
		const root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-l12-lsp-watch-'));
		const file = path.join(root, 'demo.ts');
		const uri = file.replace(/\\/g, '/');
		await fs.writeFile(file, 'const value = 1;\n', 'utf8');
		const servers: Record<string, ScopedLspServerConfig> = {
			l12: {
				command: process.execPath,
				args: [FIXTURE],
				extensionToLanguage: { '.ts': 'typescript' },
				scope: 'builtin',
				source: 'builtin',
				requestTimeoutMs: 10_000,
			},
		};
		const service = new LspLanguageService({
			resolveServers: async () => servers,
			pull: { timeoutMs: 5_000, retries: 0 },
		});
		try {
			await expect(service.openDocument(root, file, 'const value = 1;\n')).resolves.toBe(true);

			const initial = await service.pullDiagnostics(root, file);
			expect(initial.failed).toEqual([]);
			expect(initial.diagnostics.map((item) => item.message)).toContain('pull-initial');

			await fs.writeFile(file, 'const value = 2;\n', 'utf8');
			const updated = await waitFor(
				() => service.pullDiagnostics(root, file),
				(result) => result.diagnostics.some((item) => item.message === 'pull-after-watch'),
				8_000,
			);
			expect(updated.diagnostics.map((item) => item.message)).toContain('pull-after-watch');
			expect(uri).toContain('demo.ts');
		} finally {
			await service.stopAll();
			await fs.rm(root, { recursive: true, force: true });
		}
	}, 60_000);
});
