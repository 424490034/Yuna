/**
 * 压缩分隔线方法与量级标注渲染测试：
 * 方法文案按压缩方法区分，旧记录无 method 回落「已压缩」；
 * token 量级按前 → 后展示，缺后值只展示前值，均缺不展示；新增样式类仅使用 void 主题令牌。
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { render } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n/I18nContext';
import { CompactionDividerCard } from '../../../../../../../agent-chat/src/components/panel/CompactionDividerCard';

/** 构造分隔线消息 meta（与主进程落库形态一致：meta.compactionDivider 承载数据） */
function makeDivider(overrides: Record<string, unknown> = {}): Record<string, unknown> {
	return {
		compactionDivider: {
			kind: 'compaction_divider',
			level: 'summary',
			trigger: 'manual',
			method: 'soft',
			tokensBefore: 100_000,
			tokensAfter: 20_000,
			freedTokens: 80_000,
			compressedCount: 12,
			keptCount: 4,
			at: 1700000000000,
			...overrides,
		},
	};
}

/** 渲染分隔线并返回徽标节点 */
function renderBadge(overrides: Record<string, unknown> = {}): Element | null {
	const { container } = render(
		<I18nProvider>
			<CompactionDividerCard meta={makeDivider(overrides)} />
		</I18nProvider>,
	);
	return container.querySelector('[data-role="compaction-divider-badge"]');
}

/** 方法与其中文文案对照 */
const METHOD_LABELS: ReadonlyArray<[string, string]> = [
	['soft', '软压缩'],
	['handoff', '交接'],
	['snapcompact', '快照压缩'],
	['shake', '抖动压缩'],
	['remote', '远程压缩'],
	['compacted', '已压缩'],
];

describe('压缩方法文案', () => {
	for (const [method, label] of METHOD_LABELS) {
		it(`方法 ${method} 展示「${label}」`, () => {
			const badge = renderBadge({ method });
			expect(badge?.querySelector('.ref-compaction-divider-method')?.textContent).toBe(label);
		});
	}

	it('未知方法回落「已压缩」', () => {
		const badge = renderBadge({ method: 'unknown' });
		expect(badge?.querySelector('.ref-compaction-divider-method')?.textContent).toBe('已压缩');
	});

	it('旧记录无 method 回落「已压缩」', () => {
		const badge = renderBadge({ method: undefined });
		expect(badge?.querySelector('.ref-compaction-divider-method')?.textContent).toBe('已压缩');
	});
});

describe('token 量级展示', () => {
	it('前后均有时展示前 → 后', () => {
		const badge = renderBadge();
		expect(badge?.querySelector('.ref-compaction-divider-amount')?.textContent).toBe(
			'100,000 → 20,000 tokens（释放约 80,000）',
		);
	});

	it('缺后值时只展示前值', () => {
		const badge = renderBadge({ tokensAfter: undefined, freedTokens: undefined });
		expect(badge?.querySelector('.ref-compaction-divider-amount')?.textContent).toBe(
			'100,000 tokens',
		);
	});

	it('均缺时不展示量级', () => {
		const badge = renderBadge({
			tokensBefore: undefined,
			tokensAfter: undefined,
			freedTokens: undefined,
		});
		expect(badge?.querySelector('.ref-compaction-divider-amount')).toBeNull();
		expect(badge?.textContent).toBe('软压缩');
	});
});

describe('主题令牌样式类', () => {
	/** 读取 yuna 共享样式表，校验新增分隔线类使用 void 主题令牌 */
	const css = readFileSync(join(__dirname, '../../../styles/index.css'), 'utf8');

	/** 提取指定选择器的规则体 */
	function ruleBody(selector: string): string {
		const escaped = selector.replace(/[.]/g, '\\.');
		const match = new RegExp(`${escaped}\\s*\\{([^}]*)\\}`).exec(css);
		return match?.[1] ?? '';
	}

	for (const selector of [
		'.ref-compaction-divider-method',
		'.ref-compaction-divider-sep',
		'.ref-compaction-divider-amount',
		'.ref-compaction-divider-meta',
	]) {
		it(`${selector} 使用 void 主题令牌且无硬编码值`, () => {
			const body = ruleBody(selector);
			expect(body).toContain('var(--void-');
			expect(body).not.toMatch(/#[0-9a-f]{3,8}/i);
			expect(body).not.toMatch(/font-size:\s*\d+px/);
		});
	}
});
