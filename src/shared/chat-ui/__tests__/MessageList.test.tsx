// 消息列表测试：用户气泡、助手正文、思考块、工具分组、中止标记、分隔行与轮次动作
import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MessageList } from '../MessageList';
import type { ChatUiMessage, ChatUiT } from '../types';

// react-markdown 为纯 ESM 包，测试环境用轻量替身渲染正文文本
jest.mock('react-markdown', () => {
	const actualReact = jest.requireActual<typeof import('react')>('react');
	return {
		__esModule: true,
		default: jest.fn((props: { children?: ReactNode }) =>
			actualReact.createElement('div', { 'data-testid': 'md-block' }, props.children),
		),
	};
});

// remark-gfm 插件替身
jest.mock('remark-gfm', () => ({ __esModule: true, default: () => undefined }));

/** 文案注入替身：直接返回缺省文案 */
const t: ChatUiT = (_key, fallback) => fallback;

describe('MessageList', () => {
	it('渲染空态引导卡', () => {
		render(<MessageList t={t} messages={[]} />);
		expect(screen.getByText('开始新的对话')).toBeInTheDocument();
	});

	it('渲染用户气泡与助手正文、思考块、工具分组', () => {
		const messages: ChatUiMessage[] = [
			{ kind: 'user', id: 'u1', content: '请帮我读取文件' },
			{
				kind: 'assistant',
				id: 'a1',
				parts: [
					{ kind: 'thinking', id: 'th1', content: '内部推理' },
					{
						kind: 'tool-group',
						id: 'tg1',
						steps: [
							{ id: 's1', title: '读取文件', status: 'done' },
							{ id: 's2', title: '写入文件', status: 'running' },
						],
					},
					{ kind: 'text', id: 't1', content: '处理完成' },
				],
			},
		];
		render(<MessageList t={t} messages={messages} />);
		expect(screen.getByText('请帮我读取文件')).toBeInTheDocument();
		expect(screen.getByText('思考过程')).toBeInTheDocument();
		expect(screen.getByText('内部推理')).toBeInTheDocument();
		expect(screen.getByText('2 步')).toBeInTheDocument();
		expect(screen.getByText('读取文件')).toBeInTheDocument();
		expect(screen.getByText('写入文件')).toBeInTheDocument();
		expect(screen.getByText('处理完成')).toBeInTheDocument();
	});

	it('渲染中止标记与分隔行', () => {
		const messages: ChatUiMessage[] = [
			{ kind: 'divider', id: 'd1', label: '上下文已压缩' },
			{ kind: 'assistant', id: 'a2', parts: [{ kind: 'text', id: 't2', content: '部分输出' }], stopped: 'aborted' },
		];
		render(<MessageList t={t} messages={messages} />);
		expect(screen.getByText('上下文已压缩')).toBeInTheDocument();
		expect(screen.getByText('已停止生成')).toBeInTheDocument();
	});

	it('按注入动作触发轮次操作回调', () => {
		const onTurnAction = jest.fn();
		const messages: ChatUiMessage[] = [{ kind: 'user', id: 'u2', content: '你好' }];
		render(
			<MessageList
				t={t}
				messages={messages}
				actionsFor={() => [{ id: 'copy', label: '复制' }]}
				onTurnAction={onTurnAction}
			/>,
		);
		fireEvent.click(screen.getByRole('button', { name: '复制' }));
		expect(onTurnAction).toHaveBeenCalledWith('copy', { index: 0, id: 'u2', role: 'user' });
	});

	it('工具卡展开显示参数/结果与文件差异', () => {
		const messages: ChatUiMessage[] = [
			{
				kind: 'assistant',
				id: 'a3',
				parts: [
					{
						kind: 'tool-group',
						id: 'tg3',
						steps: [
							{
								id: 's3',
								title: '编辑文件',
								status: 'done',
								name: 'edit_file',
								args: { path: 'a.ts' },
								result: '已修改',
								changes: [
									{ path: 'a.ts', additions: 1, deletions: 1, diff: '@@ -1 +1 @@\n-旧\n+新' },
								],
							},
						],
					},
				],
			},
		];
		render(<MessageList t={t} messages={messages} />);
		fireEvent.click(screen.getByRole('button', { name: /edit_file/ }));
		expect(screen.getByText('参数')).toBeInTheDocument();
		expect(screen.getByText('结果')).toBeInTheDocument();
		expect(screen.getByText('文件变更')).toBeInTheDocument();
		expect(screen.getByText('已修改')).toBeInTheDocument();
		expect(screen.getByText('+新')).toBeInTheDocument();
	});

	it('设备调用渲染 xdev 专属卡', () => {
		const messages: ChatUiMessage[] = [
			{
				kind: 'assistant',
				id: 'a4',
				parts: [
					{
						kind: 'tool-group',
						id: 'tg4',
						steps: [
							{
								id: 's4',
								title: '调用设备',
								status: 'done',
								name: 'write',
								xdev: { tool: 'clash', mode: 'execute', tier: 'write', args: { proxy: 'on' } },
							},
						],
					},
				],
			},
		];
		render(<MessageList t={t} messages={messages} />);
		expect(screen.getByText('xd://clash')).toBeInTheDocument();
		expect(screen.getByText('write')).toBeInTheDocument();
		fireEvent.click(screen.getByText('xd://clash'));
		expect(screen.getByText(/proxy/)).toBeInTheDocument();
	});
});
