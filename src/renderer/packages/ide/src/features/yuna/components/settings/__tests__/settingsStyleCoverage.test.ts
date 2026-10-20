/**
 * settingsStyleCoverage.test — 设置/编辑器面板的样式类覆盖守卫。
 * 背景：搬运过程中若组件自造了 className 而样式表中无对应规则，
 * 控件会退化为无样式的裸元素（视觉上「点了没反应」），静态检查不易发现。
 * 本测试扫描设置与编辑器面板使用的 className，断言其在样式表中均有定义。
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';

/** yuna 功能目录 */
const FEATURE_ROOT = 'src/renderer/packages/ide/src/features/yuna';
/** 样式表目录 */
const STYLE_DIR = join(FEATURE_ROOT, 'styles');
/** 需要覆盖的组件目录 */
const SCAN_DIRS = [join(FEATURE_ROOT, 'components/settings'), join(FEATURE_ROOT, 'components/editor')];

/** 读取目录下的全部 CSS 文本 */
function readAllCss(dir: string): string {
	return readdirSync(dir)
		.filter((f) => extname(f) === '.css')
		.map((f) => readFileSync(join(dir, f), 'utf8'))
		.join('\n');
}

/** 递归收集目录下的 tsx 文件 */
function collectTsx(dir: string): string[] {
	const out: string[] = [];
	for (const name of readdirSync(dir)) {
		const p = join(dir, name);
		if (statSync(p).isDirectory()) {
			out.push(...collectTsx(p));
		} else if (extname(p) === '.tsx') {
			out.push(p);
		}
	}
	return out;
}

const css = readAllCss(STYLE_DIR);
const cssClasses = new Set([...css.matchAll(/\.([A-Za-z][A-Za-z0-9_-]*)/g)].map((m) => m[1]));

describe('设置/编辑器面板样式类覆盖', () => {
	it('组件使用的 className 在样式表中均有定义', () => {
		const missing: string[] = [];
		for (const file of SCAN_DIRS.flatMap(collectTsx)) {
			const src = readFileSync(file, 'utf8');
			for (const m of src.matchAll(/className=(?:"([^"]*)"|'([^']*)'|\{`([^`]*)`\})/g)) {
				const raw = m[1] ?? m[2] ?? m[3] ?? '';
				// info 剔除 ${...} 插值，仅取静态类名片段
				for (const token of raw.replace(/\$\{[^}]*\}/g, ' ').split(/\s+/)) {
					const cls = token.trim();
					if (!cls || !/^[a-z][A-Za-z0-9_-]*$/.test(cls)) continue;
					if (!cssClasses.has(cls)) missing.push(`${file}: .${cls}`);
				}
			}
		}
		expect(missing).toEqual([]);
	});
});
