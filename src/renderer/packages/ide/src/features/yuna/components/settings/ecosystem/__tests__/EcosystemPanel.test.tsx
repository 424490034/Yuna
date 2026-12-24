/**
 * 生态设置页测试：tab 顺序、来源视图落点与内容渲染。
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../../agent-chat/src/i18n/I18nContext';
import { defaultAgentCustomization } from '../../../../../../../../agent-chat/src/types/agentSettingsTypes';
import { EcosystemPanel } from '../../../../../../../../agent-chat/src/components/settings/ecosystem/EcosystemPanel';

/** 生态 RPC 调用器 */
const mockCall = jest.fn().mockResolvedValue({ ok: true });

jest.mock('../../../../../../../../agent-chat/src/apis/ecosystem', () => ({
	useEcosystemRpc: () => ({
		data: {
			discovery: {
				workspaceRoot: null,
				summary: { total: 0, byKind: {} },
				items: [],
				duplicates: [],
				errors: [],
			},
			capabilitySources: {
				generatedAt: 1,
				errors: [],
				availability: {
					user: 'available',
					workspace: 'available',
					plugin: 'available',
					legacy: 'available',
				},
				groups: [
					{ source: 'user', enabled: true, entries: [], counts: {} },
					{
						source: 'workspace',
						enabled: true,
						counts: { rule: 1 },
						entries: [{ kind: 'rule', name: 'AGENTS.md', source: 'workspace', enabled: true }],
					},
					{ source: 'plugin', enabled: true, entries: [], counts: {} },
					{ source: 'legacy', enabled: true, entries: [], counts: {} },
				],
			},
		},
		loading: false,
		error: null,
		call: mockCall,
	}),
}));

beforeEach(() => {
	mockCall.mockClear();
});

/** 渲染生态设置页 */
function renderPanel(initialTab?: 'discovery' | 'sources') {
	return render(
		<I18nProvider>
			<EcosystemPanel
				value={defaultAgentCustomization()}
				onChange={jest.fn()}
				initialTab={initialTab}
				renderSkills={() => <div>技能内容</div>}
				renderPlugins={() => <div>插件内容</div>}
				renderMcp={() => <div>MCP 内容</div>}
				renderRules={() => <div>规则内容</div>}
			/>
		</I18nProvider>,
	);
}

describe('EcosystemPanel', () => {
	it('tab 顺序为发现、来源、技能、插件、MCP、规则、钩子', () => {
		renderPanel();
		const labels = screen.getAllByRole('tab').map((tab) => tab.textContent);
		expect(labels).toEqual(['发现', '来源', '技能', '插件', 'MCP', '规则', '钩子']);
	});

	it('初始落点为来源视图时直接渲染来源卡片', () => {
		renderPanel('sources');
		expect(screen.getByRole('tab', { name: '来源' }).getAttribute('aria-selected')).toBe('true');
		expect(screen.getByRole('button', { name: /工作区/ })).toBeTruthy();
		expect(screen.queryByText('发现清单')).toBeNull();
	});

	it('切换来源 tab 渲染来源卡片并保留折叠入口', () => {
		renderPanel();
		fireEvent.click(screen.getByRole('tab', { name: '来源' }));
		const toggle = screen.getByRole('button', { name: /工作区/ });
		expect(toggle.getAttribute('aria-expanded')).toBe('false');
		fireEvent.click(toggle);
		expect(screen.getByText('AGENTS.md')).toBeTruthy();
	});
});
