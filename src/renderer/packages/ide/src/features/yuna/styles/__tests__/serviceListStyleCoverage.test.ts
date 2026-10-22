/**
 * serviceListStyleCoverage.test — 常驻服务面板的样式覆盖守卫。
 *
 * 面板改用工作区主题体系（ref-service-list* class + --void-* 令牌）呈现：
 * - class 缺失会让面板退化为无样式的裸元素（视觉上「点了没反应」）；
 * - 样式段残留与主题无关的固定色值（尤其两套主题取值相同的纯白）会造成
 *   深色主题下「白底 + 浅灰字」的可读性缺陷。
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** 样式表目录 */
const STYLE_DIR = 'src/renderer/packages/ide/src/features/yuna/styles';

/** 面板必须定义的 class 清单 */
const REQUIRED_CLASSES = [
	'ref-service-list',
	'ref-service-list-head',
	'ref-service-list-item',
	'ref-service-list-dot',
	'ref-service-list-name',
	'ref-service-list-meta',
	'ref-service-list-actions',
	'ref-service-list-btn',
	'ref-service-list-empty',
	'ref-service-list-error',
	'ref-service-list-status',
];

/** 样式表全文 */
const css = readFileSync(join(STYLE_DIR, 'index.css'), 'utf8');

/** 提取选择器命中面板 class 的全部规则块 */
function readPanelRules(): string {
	const blocks = css.match(/[^{}]*ref-service-list[^{}]*\{[^{}]*\}/g) ?? [];
	return blocks.join('\n');
}

describe('常驻服务面板样式覆盖', () => {
	it('ref-service-list* 各 class 均在 index.css 中有定义', () => {
		const rules = readPanelRules();
		const missing = REQUIRED_CLASSES.filter(
			(name) => !new RegExp(`\\.${name}(?![A-Za-z0-9_-])`).test(rules),
		);
		expect(missing).toEqual([]);
	});

	it('面板样式段不使用与主题无关的纯白令牌', () => {
		expect(readPanelRules()).not.toContain('--white');
	});

	it('面板样式段不硬编码颜色字面量', () => {
		const rules = readPanelRules();
		expect(rules).not.toMatch(/#[0-9a-f]{3,8}\b/i);
		expect(rules).not.toMatch(/\brgba?\(/i);
	});

	it('面板样式段只用主题令牌取色', () => {
		const rules = readPanelRules();
		expect(rules).toContain('var(--void-');
	});
});
