/**
 * pluginFeatureSummary 用例：能力计数、遮蔽来源、缺数据隐藏与徽标去重
 */
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import type { PluginContributionConflict } from '../../../../../../../agent-chat/src/types/pluginRuntimeTypes';
import { PluginFeatureBadges } from '../../../../../../../agent-chat/src/components/settings/plugins/PluginFeatureBadges';
import {
	countPluginContributions,
	summarizePluginFeatures,
	type PluginFeatureContributionInput,
} from '../../../../../../../agent-chat/src/components/settings/plugins/pluginFeatureSummary';

/** 构造最小插件贡献视图 */
function makePlugin(overrides: Partial<PluginFeatureContributionInput> = {}): PluginFeatureContributionInput {
	return {
		pluginId: 'user:/plugins/demo',
		skills: [],
		commands: [],
		mcpServers: [],
		...overrides,
	};
}

/** 构造一条贡献冲突（默认遮蔽 demo 插件） */
function makeConflict(params: {
	keptName: string;
	droppedPluginId?: string;
	droppedName?: string;
}): PluginContributionConflict {
	return {
		type: 'skill',
		key: 'demo',
		kept: { pluginName: params.keptName, pluginId: 'user:/plugins/keeper', scope: 'user' },
		dropped: [
			{
				pluginName: params.droppedName ?? 'demo',
				pluginId: params.droppedPluginId ?? 'user:/plugins/demo',
				scope: 'user',
			},
		],
	};
}

describe('pluginFeatureSummary', () => {
	it('统计全类型贡献为能力总数，无冲突时全部可用', () => {
		const plugin = makePlugin({
			skills: ['s1', 's2'],
			commands: ['c1'],
			mcpServers: [],
			tools: ['t1'],
			settings: ['set1'],
		});

		expect(countPluginContributions(plugin)).toBe(5);
		expect(summarizePluginFeatures({ plugin, conflicts: [] })).toEqual({
			total: 5,
			available: 5,
			shadowedBy: [],
		});
	});

	it('被其他插件遮蔽时扣减可用数并输出遮蔽来源', () => {
		const plugin = makePlugin({ skills: ['s1', 's2'], commands: ['c1'] });
		const conflicts = [makeConflict({ keptName: 'alpha' }), makeConflict({ keptName: 'alpha' })];

		expect(summarizePluginFeatures({ plugin, conflicts })).toEqual({
			total: 3,
			available: 1,
			shadowedBy: ['alpha'],
		});
	});

	it('其他插件的遮蔽记录不影响本插件可用数', () => {
		const plugin = makePlugin({ skills: ['s1'] });
		const conflicts = [
			makeConflict({ keptName: 'alpha', droppedPluginId: 'user:/plugins/other', droppedName: 'other' }),
		];

		expect(summarizePluginFeatures({ plugin, conflicts })).toEqual({
			total: 1,
			available: 1,
			shadowedBy: [],
		});
	});

	it('插件缺失或没有任何贡献时不产出汇总，避免假 0', () => {
		expect(summarizePluginFeatures({ plugin: undefined, conflicts: [] })).toBeNull();
		expect(summarizePluginFeatures({ plugin: makePlugin(), conflicts: [] })).toBeNull();
	});

	it('渲染能力计数与遮蔽徽标且不重复', () => {
		const { container } = render(
			<I18nProvider>
				<PluginFeatureBadges summary={{ total: 3, available: 2, shadowedBy: ['alpha'] }} />
			</I18nProvider>
		);

		expect(screen.getByText('能力 2/3')).toBeInTheDocument();
		expect(screen.getByText('被 alpha 遮蔽')).toBeInTheDocument();
		expect(container.querySelectorAll('.ref-market-badge')).toHaveLength(2);
		expect(container.querySelectorAll('.ref-market-badge--warn')).toHaveLength(1);
	});

	it('无遮蔽时只渲染能力计数徽标', () => {
		const { container } = render(
			<I18nProvider>
				<PluginFeatureBadges summary={{ total: 2, available: 2, shadowedBy: [] }} />
			</I18nProvider>
		);

		expect(screen.getByText('能力 2/2')).toBeInTheDocument();
		expect(screen.queryByText(/遮蔽/)).toBeNull();
		expect(container.querySelectorAll('.ref-market-badge')).toHaveLength(1);
	});

	it('无能力数据时不渲染任何徽标', () => {
		const { container } = render(
			<I18nProvider>
				<PluginFeatureBadges summary={null} />
			</I18nProvider>
		);

		expect(container.querySelectorAll('.ref-market-badge')).toHaveLength(0);
	});
});
