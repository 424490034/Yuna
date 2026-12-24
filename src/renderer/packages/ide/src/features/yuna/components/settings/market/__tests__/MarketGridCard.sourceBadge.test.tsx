/**
 * MarketGridCard 来源徽标用例：各来源渲染、缺省隐藏、窄布局不挤压标题。
 */
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MarketGridCard } from '../../../../../../../../agent-chat/src/components/settings/market/MarketGridCard';
import type { MarketSourceBadgeView, MarketSourceKind } from '../../../../../../../../agent-chat/src/components/settings/market/marketSourceBadgeCore';

/** 各来源徽标文案 */
const LABELS: Record<MarketSourceKind, string> = {
	npm: 'npm',
	git: 'Git',
	local: '本地',
	url: 'URL',
};

/** 构造来源徽标展示数据 */
function makeBadge(kind: MarketSourceKind): MarketSourceBadgeView {
	const label = LABELS[kind];
	return { kind, label, title: `来源：${label}`, ariaLabel: `来源：${label}` };
}

describe('MarketGridCard 来源徽标', () => {
	it.each(['npm', 'git', 'local', 'url'] as MarketSourceKind[])(
		'渲染 %s 来源徽标且图标可访问性正确',
		(kind) => {
			render(<MarketGridCard name="demo" sourceBadge={makeBadge(kind)} />);

			const badge = screen.getByLabelText(`来源：${LABELS[kind]}`);
			expect(badge).toHaveClass('ref-market-badge--source');
			expect(badge).toHaveAttribute('title', `来源：${LABELS[kind]}`);
			expect(badge).toHaveAttribute('data-source-kind', kind);
			expect(badge.querySelector('svg')).not.toBeNull();
		},
	);

	it('来源缺省时不渲染来源徽标', () => {
		render(<MarketGridCard name="demo" />);
		expect(document.querySelector('.ref-market-badge--source')).toBeNull();
	});

	it('窄布局下来源徽标位于徽标行，不挤压标题', () => {
		render(
			<div className="ref-market-narrow">
				<MarketGridCard
					name={'very-long-market-package-name-'.repeat(6)}
					sourceBadge={makeBadge('npm')}
					badges={['@demo/mcp', 'v1.0.0']}
				/>
			</div>,
		);

		const source = document.querySelector('.ref-market-badge--source');
		expect(source).not.toBeNull();
		expect(source?.closest('.ref-market-card-head')).toBeNull();
		expect(source?.closest('.ref-market-card-badges')).not.toBeNull();
	});
});

