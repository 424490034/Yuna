/**
 * settingsStyleCoverage.test — 设置/编辑器面板的样式类覆盖守卫。
 *
 * 背景：若组件自造了 className 而样式表中无对应规则，可交互控件会退化为无样式的裸元素
 * （视觉上「点了没反应」），静态检查与肉眼排查都容易漏掉。
 *
 * 判定口径：聚焦「可交互控件」（role=switch/checkbox 的按钮与输入）必须有对应样式类；
 * 纯语义标记类（如仅用于标识区块归属、无配套子样式的类）不纳入判定。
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

describe('设置/编辑器面板可交互控件样式覆盖', () => {
	it('开关类控件的 className 均有 CSS 规则（防止退化为无样式裸控件）', () => {
		const problems: string[] = [];
		for (const file of SCAN_DIRS.flatMap(collectTsx)) {
			const src = readFileSync(file, 'utf8');
			// info 匹配 role="switch" / role="checkbox" 的元素标签
			for (const m of src.matchAll(/<(button|input)\b[^>]*?role=["'](?:switch|checkbox)["'][^>]*?>/gs)) {
				const tag = m[0];
				const clsM = tag.match(/className=(?:"([^"]*)"|'([^']*)'|\{`([^`]*)`\})/);
				if (!clsM) {
					problems.push(`${file}: role 控件缺少 className`);
					continue;
				}
				const raw = clsM[1] ?? clsM[2] ?? clsM[3] ?? '';
				// info 剔除 ${...} 插值，仅取静态类名片段
				const tokens = raw
					.replace(/\$\{[^}]*\}/g, ' ')
					.split(/\s+/)
					.map((t) => t.trim())
					.filter((t) => t && /^[a-z][A-Za-z0-9_-]*$/.test(t) && !t.endsWith('-'));
				for (const t of tokens) {
					if (!new RegExp(`\\.${t}(?![A-Za-z0-9_-])`).test(css)) {
						problems.push(`${file}: .${t} 无 CSS 规则`);
					}
				}
			}
		}
		expect(problems).toEqual([]);
	});

	it('编辑器设置页的开关统一使用主题开关类（不得自造平行类名）', () => {
		const file = join(FEATURE_ROOT, 'components/editor/EditorSettingsPanel.tsx');
		const src = readFileSync(file, 'utf8');
		// info 自造平行类名会绕过既有开关样式，导致开关视觉退化为裸按钮
		expect(src).not.toContain('ref-settings-agent-toggle');
	});
});
