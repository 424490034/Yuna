/**
 * ask 表单对话框测试：选项、其他输入、校验、备注与取消。
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
jest.mock('../../../../../../../agent-chat/src/apis/voice', () => ({
	useSpeakVoice: () => [{}, jest.fn().mockResolvedValue({ data: { ok: true } })],
	useStopVoice: () => [{}, jest.fn().mockResolvedValue({ data: { ok: true } })],
}));
import { parseAskForm } from '../../../../../../../../../shared/ide/askForm/parse';
import type { AgentUserInputRequest } from '../../../../../../../agent-chat/src/types/agentSessionTypes';
import { AskFormDialog } from '../../../../../../../agent-chat/src/components/panel/AskFormDialog';

/** 构造 ask 请求 */
function makeRequest(html: string): AgentUserInputRequest {
	return {
		requestId: 'ui:t:1',
		agentId: 'agent-1',
		agentTitle: 'Yuna',
		html,
		form: parseAskForm(html),
		createdAt: 1,
	};
}

/** 渲染对话框 */
function renderDialog(html: string, onSubmit = jest.fn().mockResolvedValue(undefined)) {
	render(
		<I18nProvider>
			<AskFormDialog request={makeRequest(html)} onSubmit={onSubmit} />
		</I18nProvider>,
	);
	return onSubmit;
}

describe('AskFormDialog', () => {
	it('渲染上下文与字段，并提交表单数据', async () => {
		const onSubmit = renderDialog(`
			<form>
				<p>选择数据库</p>
				<label><input type="radio" name="db" value="sqlite"> SQLite</label>
				<label><input type="radio" name="db" value="pg"> Postgres</label>
				<label>连接数 <input type="number" name="conn" min="1" max="10" required></label>
				<label><input type="checkbox" name="flags" value="a"> A</label>
				<label><input type="checkbox" name="flags" value="b"> B</label>
				<label>备注 <textarea name="note"></textarea></label>
			</form>
		`);
		expect(screen.getByText('选择数据库')).toBeInTheDocument();
		fireEvent.click(screen.getByLabelText(/SQLite/));
		fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '5' } });
		fireEvent.click(screen.getAllByRole('checkbox')[0] as HTMLElement);
		const noteBox = screen.getAllByRole('textbox').find((node) => node.tagName === 'TEXTAREA');
		fireEvent.change(noteBox as HTMLTextAreaElement, { target: { value: '说明' } });
		// info 提交流程异步复位 submitting，需在 act 内等待微任务收敛
		await act(async () => {
			fireEvent.click(screen.getByRole('button', { name: '提交' }));
		});
		expect(onSubmit).toHaveBeenCalledWith({
			data: { db: 'sqlite', conn: 5, flags: ['a'], note: '说明' },
		});
	});

	it('必填校验失败时不提交并展示错误', () => {
		const onSubmit = renderDialog(`
			<form>
				<label>连接数 <input type="number" name="conn" min="1" max="10" required></label>
			</form>
		`);
		fireEvent.click(screen.getByRole('button', { name: '提交' }));
		expect(onSubmit).not.toHaveBeenCalled();
		expect(screen.getByText('Required')).toBeInTheDocument();
	});

	it('“其他”自由输入覆盖单选取值', async () => {
		const onSubmit = renderDialog(`
			<form>
				<p>选择</p>
				<label><input type="radio" name="pick" value="a"> 甲</label>
				<label><input type="radio" name="pick" value="b"> 乙</label>
			</form>
		`);
		fireEvent.click(screen.getByRole('radio', { name: /其他/ }));
		fireEvent.change(screen.getByPlaceholderText('请输入自定义答案'), {
			target: { value: '自定义' },
		});
		await act(async () => {
			fireEvent.click(screen.getByRole('button', { name: '提交' }));
		});
		expect(onSubmit).toHaveBeenCalledWith({ data: { pick: '自定义' } });
	});

	it('选项备注随提交回传', async () => {
		const onSubmit = renderDialog(`
			<form>
				<p>选择</p>
				<label><input type="radio" name="pick" value="a"> 甲</label>
				<label><input type="radio" name="pick" value="b"> 乙</label>
			</form>
		`);
		fireEvent.click(screen.getByRole('radio', { name: /甲/ }));
		fireEvent.click(screen.getAllByRole('button', { name: '备注' })[0] as HTMLElement);
		fireEvent.change(screen.getByPlaceholderText('为该选项补充说明（可选）'), {
			target: { value: '补充' },
		});
		await act(async () => {
			fireEvent.click(screen.getByRole('button', { name: '提交' }));
		});
		expect(onSubmit).toHaveBeenCalledWith({
			data: { pick: 'a' },
			optionNotes: [
				{ name: 'pick', question: '选择', option: '甲', value: 'a', text: '补充' },
			],
		});
	});

	it('下拉字段提交选中值', async () => {
		const onSubmit = renderDialog(`
			<form>
				<label>环境 <select name="env"><option value="dev">开发</option><option value="prod" selected>生产</option></select></label>
			</form>
		`);
		fireEvent.change(screen.getByRole('combobox'), { target: { value: 'prod' } });
		await act(async () => {
			fireEvent.click(screen.getByRole('button', { name: '提交' }));
		});
		expect(onSubmit).toHaveBeenCalledWith({ data: { env: 'prod' } });
	});

	it('取消回传取消标记', async () => {
		const onSubmit = renderDialog(
			'<form><label><input name="x"></label></form>',
		);
		await act(async () => {
			fireEvent.click(screen.getByRole('button', { name: '取消' }));
		});
		expect(onSubmit).toHaveBeenCalledWith({ data: {}, aborted: true });
	});

	it('下拉选择题默认可选“其他”并手动输入', async () => {
		const onSubmit = renderDialog(
			'<form><label>环境 <select name="env"><option>开发</option><option>生产</option></select></label></form>',
		);
		const other = screen.getByRole('option', { name: '其他' });
		fireEvent.change(screen.getByRole('combobox'), {
			target: { value: other.getAttribute('value') ?? '' },
		});
		fireEvent.change(screen.getByPlaceholderText('请输入自定义答案'), {
			target: { value: '自定义环境' },
		});
		await act(async () => {
			fireEvent.click(screen.getByRole('button', { name: '提交' }));
		});
		expect(onSubmit).toHaveBeenCalledWith({ data: { env: '自定义环境' } });
	});

	it('快照 JSON 往返后字段块仍渲染（identity 丢失按文档序兜底）', async () => {
		const html = `
			<form>
				<p>选择标语</p>
				<label><input type="radio" name="slogan" value="甲" checked> 甲</label>
				<label><input type="radio" name="slogan" value="乙"> 乙</label>
			</form>
		`;
		// info 模拟跨进程快照：JSON 序列化后 block.field 与 fields 数组不再同口径
		const request: AgentUserInputRequest = {
			requestId: 'ui:t:1',
			agentId: 'agent-1',
			agentTitle: 'Yuna',
			html,
			form: JSON.parse(JSON.stringify(parseAskForm(html))),
			createdAt: 1,
		};
		const onSubmit = jest.fn().mockResolvedValue(undefined);
		render(
			<I18nProvider>
				<AskFormDialog request={request} onSubmit={onSubmit} />
			</I18nProvider>,
		);
		expect(screen.getByText('选择标语')).toBeInTheDocument();
		expect(screen.getAllByRole('radio')).toHaveLength(3);
		fireEvent.click(screen.getByRole('radio', { name: /乙/ }));
		await act(async () => {
			fireEvent.click(screen.getByRole('button', { name: '提交' }));
		});
		expect(onSubmit).toHaveBeenCalledWith({ data: { slogan: '乙' } });
	});
});
