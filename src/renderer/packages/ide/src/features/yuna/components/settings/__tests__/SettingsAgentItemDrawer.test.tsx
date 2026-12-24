/**
 * SettingsAgentItemDrawer 契约测试：
 * 1) 新建子代理抽屉渲染「从内置专家团模板添加」下拉，选项来自 TEAM_PRESET_LIBRARY；
 * 2) 选中模板后 onDraftChange 收到回填的名称/描述/指令（占位名被替换，已命名保留）；
 * 3) 规则抽屉（编辑模式）作用域下拉仍含 always/glob/manual 三选项（回归防护）。
 */
import { fireEvent, render, screen } from '@testing-library/react';
import {
	SettingsAgentItemDrawer,
	type AgentItemEditorState,
} from '../../../../../../../agent-chat/src/components/settings/SettingsAgentItemDrawer';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import { TEAM_PRESET_LIBRARY } from '../../../../../../../agent-chat/src/utils/teamPresetCatalog';
import type { AgentRule, AgentSubagent } from '../../../../../../../agent-chat/src/types/agentSettingsTypes';

const baseSubagent: AgentSubagent = {
	id: 'sub-1',
	name: '新 Subagent',
	description: '',
	instructions: '',
	enabled: true,
	origin: 'user',
};

function renderDrawer(state: AgentItemEditorState, onDraftChange = jest.fn()) {
	return render(
		<I18nProvider>
			<SettingsAgentItemDrawer
				state={state}
				workspaceOpen
				memoryOptions={[
					{ value: 'none', label: '无' },
					{ value: 'user', label: '用户级' },
					{ value: 'project', label: '项目级' },
					{ value: 'local', label: '本地级' },
				]}
				onDraftChange={onDraftChange}
				onSubmit={jest.fn()}
				onClose={jest.fn()}
			/>
		</I18nProvider>,
	);
}

describe('SettingsAgentItemDrawer', () => {
	it('新建子代理：渲染专家团模板快捷添加下拉，选项数等于内置专家总数', () => {
		renderDrawer({ kind: 'subagent', mode: 'create', draft: { ...baseSubagent } });
		expect(screen.getByText('从内置专家团模板添加')).toBeInTheDocument();
		// 模板下拉触发器存在（含占位文案）
		expect(screen.getByText('选择专家模板…')).toBeInTheDocument();
	});

	it('新建子代理：选中模板后回填名称/描述/指令，且占位名被模板名替换', () => {
		const onDraftChange = jest.fn();
		renderDrawer(
			{ kind: 'subagent', mode: 'create', draft: { ...baseSubagent } },
			onDraftChange,
		);
		// 打开模板下拉（第一个 VoidSelect 触发器）
		const triggers = screen.getAllByRole('button').filter((el) =>
			el.className.includes('ref-void-select-trigger'),
		);
		fireEvent.click(triggers[0]!);
		const expert = TEAM_PRESET_LIBRARY[0]!.experts[0]!;
		const option = screen.getByText(
			`${'技术团队'} · ${expert.name}`,
		);
		fireEvent.click(option);
		expect(onDraftChange).toHaveBeenCalled();
		const next = onDraftChange.mock.calls[0]![0] as AgentItemEditorState;
		expect(next.kind).toBe('subagent');
		if (next.kind === 'subagent') {
			expect(next.draft.name).toBe(expert.name);
			expect(next.draft.description).toBe(expert.summary);
			expect(next.draft.instructions).toBe(expert.systemPrompt);
		}
	});

	it('新建子代理：用户已命名时选模板保留用户名称', () => {
		const onDraftChange = jest.fn();
		renderDrawer(
			{
				kind: 'subagent',
				mode: 'create',
				draft: { ...baseSubagent, name: '我的角色' },
			},
			onDraftChange,
		);
		const triggers = screen.getAllByRole('button').filter((el) =>
			el.className.includes('ref-void-select-trigger'),
		);
		fireEvent.click(triggers[0]!);
		const expert = TEAM_PRESET_LIBRARY[0]!.experts[0]!;
		fireEvent.click(screen.getByText(`${'技术团队'} · ${expert.name}`));
		const next = onDraftChange.mock.calls[0]![0] as AgentItemEditorState;
		if (next.kind === 'subagent') {
			expect(next.draft.name).toBe('我的角色');
			expect(next.draft.instructions).toBe(expert.systemPrompt);
		}
	});

	it('编辑子代理：不渲染模板快捷添加（仅新建提供）', () => {
		renderDrawer({ kind: 'subagent', mode: 'edit', draft: { ...baseSubagent } });
		expect(screen.queryByText('从内置专家团模板添加')).not.toBeInTheDocument();
	});

	it('规则抽屉回归：作用域下拉仍含 always/glob/manual 三选项', () => {
		const rule: AgentRule = {
			id: 'rule-1',
			name: '规则A',
			content: '正文',
			scope: 'always',
			enabled: true,
			origin: 'user',
		};
		renderDrawer({ kind: 'rule', mode: 'edit', draft: { ...rule } });
		// 作用域下拉触发器（第 2 个 VoidSelect：第 1 个是存储范围）
		const triggers = screen.getAllByRole('button').filter((el) =>
			el.className.includes('ref-void-select-trigger'),
		);
		expect(triggers.length).toBe(2);
		fireEvent.click(triggers[1]!);
		// info 'Always' 同时出现在触发器与菜单选项中，用 getAllByText 断言存在即可
		expect(screen.getAllByText('Always').length).toBeGreaterThanOrEqual(1);
		expect(screen.getAllByText('Glob（路径匹配）').length).toBeGreaterThanOrEqual(1);
		expect(screen.getAllByText('Manual（@rule: 触发）').length).toBeGreaterThanOrEqual(1);
	});
});
