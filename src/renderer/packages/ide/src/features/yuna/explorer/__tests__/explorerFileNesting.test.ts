/**
 * explorerFileNesting 单测：默认规则嵌套、目录不参与、先匹配者优先。
 */

import { nestSiblings } from '../explorerFileNesting';
import {
	DEFAULT_FILE_NESTING_PATTERNS,
	formatFileNestingPatterns,
	parseFileNestingPatterns,
} from '../explorerSettings';
import type { ExplorerNode } from '../explorerModel';

/** 构造文件节点 */
function file(rel: string): ExplorerNode {
	return {
		rel,
		name: rel.split('/').pop() ?? rel,
		kind: 'file',
		rootKey: 'rk',
		parent: null,
		children: [],
		loaded: true,
		ignored: false,
		mtimeMs: 0,
	};
}

/** 构造目录节点 */
function dir(rel: string): ExplorerNode {
	return {
		rel,
		name: rel.split('/').pop() ?? rel,
		kind: 'dir',
		rootKey: 'rk',
		parent: null,
		children: [],
		loaded: true,
		ignored: false,
		mtimeMs: 0,
	};
}

describe('nestSiblings', () => {
	it('按默认规则把 a.js 收进 a.ts 下', () => {
		const entries = nestSiblings([file('a.ts'), file('a.js'), file('b.ts')], DEFAULT_FILE_NESTING_PATTERNS);
		expect(entries.map((e) => e.node.name)).toEqual(['a.ts', 'b.ts']);
		expect(entries[0].nested.map((n) => n.name)).toEqual(['a.js']);
	});

	it('package.json 收纳 lock 文件', () => {
		const entries = nestSiblings(
			[file('package.json'), file('package-lock.json'), file('pnpm-lock.yaml')],
			DEFAULT_FILE_NESTING_PATTERNS,
		);
		expect(entries).toHaveLength(1);
		expect(entries[0].nested.map((n) => n.name)).toEqual(['package-lock.json', 'pnpm-lock.yaml']);
	});

	it('目录不参与嵌套', () => {
		const entries = nestSiblings([file('a.ts'), dir('a.js')], DEFAULT_FILE_NESTING_PATTERNS);
		expect(entries.map((e) => e.node.name)).toEqual(['a.ts', 'a.js']);
		expect(entries[1].nested).toEqual([]);
	});

	it('同一子文件只被首个匹配父文件收纳', () => {
		const patterns = { '*.ts': '${capture}.js', '*.tsx': '${capture}.js' };
		const entries = nestSiblings([file('a.ts'), file('a.tsx'), file('a.js')], patterns);
		expect(entries.map((e) => e.node.name)).toEqual(['a.ts', 'a.tsx']);
		expect(entries[0].nested.map((n) => n.name)).toEqual(['a.js']);
		expect(entries[1].nested).toEqual([]);
	});
});

describe('文件嵌套规则文本编解码', () => {
	it('格式化后可解析回原对象', () => {
		const patterns = { '*.ts': '${capture}.js, ${capture}.d.ts', 'package.json': 'pnpm-lock.yaml' };
		expect(parseFileNestingPatterns(formatFileNestingPatterns(patterns))).toEqual(patterns);
	});

	it('忽略空行/注释与缺少等号的行', () => {
		expect(parseFileNestingPatterns('*.ts = ${capture}.js\n\n# note\ninvalid line\nx = y')).toEqual({
			'*.ts': '${capture}.js',
			x: 'y',
		});
	});
});
