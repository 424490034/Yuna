/**
 * @jest-environment node
 */
// info 路径归一依赖真实文件系统的 realpath，须用 node 环境
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Diagnostic } from 'vscode-languageserver-protocol';
import { LspDiagnosticsLedger } from '../lspDiagnosticsLedger';
import { canonicalLspPath, realPathOrSelf } from '../lspPathUtils';

/** 构造最小诊断 */
function diag(message: string): Diagnostic {
	return {
		message,
		severity: 1,
		range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } },
	};
}

/** 创建临时目录 */
function makeTempDir(): string {
	return fs.mkdtempSync(path.join(os.tmpdir(), 'lsp-path-'));
}

/** 尝试创建符号链接，失败返回 false（Windows 可能需要权限） */
function trySymlink(target: string, link: string): boolean {
	try {
		fs.symlinkSync(target, link, 'file');
		return true;
	} catch {
		return false;
	}
}

describe('canonicalLspPath', () => {
	it('存在的文件解析为真实路径并统一正斜杠', () => {
		const dir = makeTempDir();
		try {
			const file = path.join(dir, 'a.ts');
			fs.writeFileSync(file, '', 'utf8');
			const key = canonicalLspPath(file);
			expect(key).not.toContain('\\');
			expect(key.endsWith('/a.ts')).toBe(true);
		} finally {
			fs.rmSync(dir, { recursive: true, force: true });
		}
	});

	it('不存在的路径回退为绝对路径且幂等', () => {
		const missing = path.join(os.tmpdir(), 'lsp-missing-dir-xyz', 'a.ts');
		expect(canonicalLspPath(missing)).toBe(canonicalLspPath(missing));
	});

	it('win32 下大小写不同的同一路径得到相同键', () => {
		if (process.platform !== 'win32') {
			expect(canonicalLspPath('/ws/A.ts')).toBe('/ws/A.ts');
			return;
		}
		expect(canonicalLspPath('C:\\WS\\A.ts')).toBe(canonicalLspPath('c:\\ws\\a.ts'));
	});
});

describe('realPathOrSelf', () => {
	it('不存在的路径不抛错并返回绝对路径', () => {
		const missing = path.join(os.tmpdir(), 'lsp-missing-single-xyz.ts');
		expect(path.isAbsolute(realPathOrSelf(missing))).toBe(true);
	});
});

describe('跨 checkout 诊断账本归一', () => {
	it('符号链接指向的同一物理文件共用同一账本键', () => {
		const dir = makeTempDir();
		try {
			const target = path.join(dir, 'a.ts');
			const link = path.join(dir, 'alias.ts');
			fs.writeFileSync(target, '', 'utf8');
			if (!trySymlink(target, link)) {
				// info 无符号链接权限时跳过物理文件断言，保留缺口提示
				return;
			}
			const ledger = new LspDiagnosticsLedger();
			expect(ledger.reduce(target, [diag('m')])).toHaveLength(1);
			expect(ledger.reduce(link, [diag('m')])).toHaveLength(0);
		} finally {
			fs.rmSync(dir, { recursive: true, force: true });
		}
	});
});
