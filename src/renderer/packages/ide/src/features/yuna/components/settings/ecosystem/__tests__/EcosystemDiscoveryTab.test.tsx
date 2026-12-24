/**
 * EcosystemDiscoveryTab 渲染回归：duplicates 含空 path 的 dropped 条目时不撞 key。
 *
 * 背景：cordis 行包贡献视图无磁盘安装目录（installDir 为空串），同名覆盖记录的
 * dropped 条目 source/path 全空——旧版渲染 key 只拼 `source:path`，多条 dropped
 * 的 key 退化为相同（`plugin:`），触发 React duplicate-key 警告并丢弃后续条目。
 */
import { render, screen } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../../agent-chat/src/i18n/I18nContext';
import { EcosystemDiscoveryTab } from '../../../../../../../../agent-chat/src/components/settings/ecosystem/EcosystemDiscoveryTab';
import type { EcosystemDiscoverySnapshot } from '../../../../../../../../agent-chat/src/types/ecosystemTypes';

/** 构造发现快照 */
function makeSnapshot(duplicates: EcosystemDiscoverySnapshot['duplicates']): EcosystemDiscoverySnapshot {
	return {
		workspaceRoot: null,
		scannedAt: 1,
		items: [],
		disabled: [],
		filtered: [],
		suppressed: [],
		equivalentShadowed: [],
		duplicates,
		summary: { total: duplicates.length, byKind: { plugin: duplicates.length }, bySource: {}, byProvider: {} },
		errors: [],
	};
}

describe('EcosystemDiscoveryTab duplicates 渲染', () => {
	it('多条空 path 的 dropped 条目全部渲染且不产生 duplicate-key 警告', () => {
		// 复刻 cordis 贡献视图形态：dropped 条目 source/path 全空，仅 name 可区分
		const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
		const snapshot = makeSnapshot([
			{
				kind: 'plugin',
				name: 'cua-runtime',
				kept: { kind: 'plugin', name: 'cua-runtime', source: 'plugin', path: '' },
				dropped: [
					{ kind: 'plugin', name: 'command-feedback', source: 'plugin', path: '' },
					{ kind: 'plugin', name: 'command-compact', source: 'plugin', path: '' },
					{ kind: 'plugin', name: 'preset-standard', source: 'plugin', path: '' },
					{ kind: 'plugin', name: 'ui-cua', source: 'plugin', path: '' },
				],
			},
		]);
		try {
			render(
				<I18nProvider>
					<EcosystemDiscoveryTab snapshot={snapshot} loading={false} onRefresh={jest.fn()} />
				</I18nProvider>,
			);
			// 4 条 dropped 全部渲染（覆盖文案按 dropped 条目数出现）
			expect(screen.getAllByText(/覆盖：plugin/)).toHaveLength(4);
			// 不产生 React duplicate-key 警告
			const keyWarnings = errorSpy.mock.calls.filter((call) =>
				call.some((arg) => typeof arg === 'string' && arg.includes('same key')),
			);
			expect(keyWarnings).toHaveLength(0);
		} finally {
			errorSpy.mockRestore();
		}
	});
});
