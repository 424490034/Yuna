/**
 * 历史 thinking 渲染契约：持久化思考以折叠块呈现，正文不再承载「思考」引用块。
 */
import type { ComponentProps, ReactNode } from 'react';
import { fireEvent, render } from '@testing-library/react';
import { ChatMarkdown } from '../../../../../../../agent-chat/src/components/panel/ChatMarkdown';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';

// info 测试环境关闭 DEV 分支，避免探针日志影响断言
jest.mock('../../../../../../../agent-chat/src/components/panel/devEnv', () => ({ isDevEnv: false }));
jest.mock('../../../../../../../agent-chat/src/utils/debugLog', () => ({ debugLog: () => undefined }));
// info markdown 渲染器在 Jest（CJS）下为 ESM 包，替换为纯文本容器保留文案断言
jest.mock('react-markdown', () => ({
	__esModule: true,
	default: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));
jest.mock('remark-gfm', () => ({ __esModule: true, default: () => undefined }));
// info 工具/文件卡片与思考折叠无关，替换为空壳降低渲染依赖
jest.mock('../../../../../../../agent-chat/src/components/panel/AgentActivityGroup', () => ({ AgentActivityGroup: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/AgentCommandCard', () => ({ AgentCommandCard: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/XdevToolCallCard', () => ({ XdevToolCallCard: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/AgentDiffCard', () => ({ AgentDiffCard: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/AgentStreamingFenceCard', () => ({ AgentStreamingFenceCard: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/AgentEditCard', () => ({ AgentEditCard: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/AgentResultCard', () => ({ AgentResultCard: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/AgentToolCard', () => ({ AgentToolCard: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/debugCard/AgentDebugCard', () => ({ AgentDebugCard: () => null }));

/** 渲染 ChatMarkdown（统一包 I18nProvider） */
function renderMarkdown(props: Partial<ComponentProps<typeof ChatMarkdown>>) {
	return render(
		<I18nProvider>
			<ChatMarkdown content="" {...props} />
		</I18nProvider>,
	);
}

describe('ChatMarkdown 历史 thinking', () => {
	it('普通对话：thinking 渲染为折叠块，content 不含引用块降级', () => {
		const { container } = renderMarkdown({
			content: '最终答案',
			thinking: '先分析\n再执行',
		});

		const block = container.querySelector('.ref-thought-block');
		expect(block).not.toBeNull();
		expect(block?.textContent).toContain('先分析');
		expect(block?.textContent).toContain('再执行');
		expect(container.textContent).toContain('最终答案');
		expect(container.textContent).not.toContain('> **思考**');
	});

	it('agent 模式：历史 thinking 进入过程区折叠条目', () => {
		const { container } = renderMarkdown({
			content: '最终答案',
			thinking: '检查仓库结构',
			agentUi: true,
			renderMode: 'preflight',
		});

		// info 历史过程区默认收起：展开后思考条目挂载
		const toggle = container.querySelector('.ref-preflight-shell-toggle');
		expect(toggle).not.toBeNull();
		fireEvent.click(toggle as Element);
		expect(container.querySelector('.ref-preflight-thinking')).not.toBeNull();
		expect(container.textContent).toContain('检查仓库结构');
	});

	it('过程区壳头把请求诊断状态渲染进括号', () => {
		const { container } = renderMarkdown({
			content: '最终答案',
			thinking: '检查仓库结构',
			agentUi: true,
			renderMode: 'preflight',
			preflightStatusNote: '流静默 138s',
		});

		const note = container.querySelector('.ref-preflight-shell-status-note');
		expect(note?.textContent).toContain('流静默 138s');
	});

	it('agent 模式 outcome 区不重复渲染历史 thinking', () => {
		const { container } = renderMarkdown({
			content: '最终答案',
			thinking: '只出现在过程区',
			agentUi: true,
			renderMode: 'outcome',
		});

		expect(container.querySelector('.ref-thought-block')).toBeNull();
		expect(container.querySelector('.ref-preflight-thinking')).toBeNull();
		expect(container.textContent).not.toContain('只出现在过程区');
	});

	it('老数据无 thinking：不渲染任何思考折叠块', () => {
		const { container } = renderMarkdown({ content: '历史回复', agentUi: true });

		expect(container.querySelector('.ref-thought-block')).toBeNull();
		expect(container.textContent).toContain('历史回复');
	});
});
