import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { findYunaDeepImports } from '../check-yuna-deep-import';

/** 写入临时源码文件 */
function writeSource(root: string, relativePath: string, content: string): void {
	const target = path.join(root, relativePath);
	mkdirSync(path.dirname(target), { recursive: true });
	writeFileSync(target, content, 'utf8');
}

/** 创建临时项目根目录 */
function createRoot(prefix: string): string {
	return mkdtempSync(path.join(tmpdir(), prefix));
}

describe('check-yuna-deep-import', () => {
	it('命中 yuna 面板深链引用', () => {
		const root = createRoot('yuna-deep-');
		try {
			writeSource(
				root,
				'src/renderer/src/app.ts',
				"import { AgentChatPanel } from '@renderer/packages/ide/src/features/yuna/components/panel/AgentChatPanel';\n"
			);
			const violations = findYunaDeepImports(root);
			expect(violations).toHaveLength(1);
			expect(violations[0].line).toBe(1);
			expect(violations[0].specifier).toContain('features/yuna/components/panel/AgentChatPanel');
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it('panelEntry 入口合法', () => {
		const root = createRoot('yuna-entry-');
		try {
			writeSource(
				root,
				'src/renderer/src/app.ts',
				"import { AgentChatPanel } from '@renderer/packages/ide/src/features/yuna/panelEntry';\n"
			);
			expect(findYunaDeepImports(root)).toEqual([]);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it('非 yuna 路径忽略', () => {
		const root = createRoot('yuna-other-');
		try {
			writeSource(
				root,
				'src/renderer/src/app.ts',
				"import { foo } from '@renderer/packages/ide/src/features/other/foo';\n"
			);
			expect(findYunaDeepImports(root)).toEqual([]);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it('相对路径深链同样违规', () => {
		const root = createRoot('yuna-relative-');
		try {
			writeSource(
				root,
				'src/renderer/src/app.ts',
				"import { monaco } from '../../../packages/ide/src/features/yuna/utils/monacoSetup';\n"
			);
			const violations = findYunaDeepImports(root);
			expect(violations).toHaveLength(1);
			expect(violations[0].file).toBe(path.join('src', 'renderer', 'src', 'app.ts'));
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it('require 与动态 import 都会被扫描', () => {
		const root = createRoot('yuna-specifiers-');
		try {
			writeSource(
				root,
				'src/renderer/src/app.ts',
				"const a = require('@renderer/packages/ide/src/features/yuna/i18n/I18nContext');\nconst b = import('@renderer/packages/ide/src/features/yuna/shell/YunaWorkspace');\n"
			);
			const violations = findYunaDeepImports(root);
			expect(violations).toHaveLength(2);
			expect(violations.map((item) => item.line)).toEqual([1, 2]);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it('side-effect import 深链违规命中', () => {
		const root = createRoot('yuna-side-effect-');
		try {
			writeSource(
				root,
				'src/renderer/src/app.ts',
				"import '@renderer/packages/ide/src/features/yuna/styles/theme.css';\n"
			);
			const violations = findYunaDeepImports(root);
			expect(violations).toHaveLength(1);
			expect(violations[0].specifier).toContain('features/yuna/styles/theme.css');
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it('仅注释出现 yuna 路径不违规', () => {
		const root = createRoot('yuna-comment-');
		try {
			writeSource(
				root,
				'src/renderer/src/app.ts',
				"// import '@renderer/packages/ide/src/features/yuna/styles/theme.css';\nconst text = \"packages/ide/src/features/yuna/foo\";\n"
			);
			expect(findYunaDeepImports(root)).toEqual([]);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it('export from 深链违规命中', () => {
		const root = createRoot('yuna-export-');
		try {
			writeSource(
				root,
				'src/renderer/src/app.ts',
				"export { AgentChatPanel } from '@renderer/packages/ide/src/features/yuna/components/panel/AgentChatPanel';\n"
			);
			expect(findYunaDeepImports(root)).toHaveLength(1);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});
