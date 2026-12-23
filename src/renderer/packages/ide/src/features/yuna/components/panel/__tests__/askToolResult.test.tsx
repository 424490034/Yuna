/**
 * ask 工具结果与问题朗读文本测试。
 */
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import { parseAskForm } from '../../../../../../../../../shared/ide/askForm/parse';
import { buildAskQuestionText } from '../../../../../../../agent-chat/src/hooks/useAskQuestionSpeech';
import type { AgentUserInputRequest } from '../../../../../../../agent-chat/src/types/agentSessionTypes';
import { AskToolResult, parseAskToolResult } from '../../../../../../../agent-chat/src/components/panel/AskToolResult';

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

describe('parseAskToolResult', () => {
	it('解析答案 JSON 与选项备注', () => {
		const result = [
			'User answers:',
			'{',
			'  "db": "sqlite",',
			'  "tags": ["a", "b"],',
			'  "n": 3',
			'}',
			'Option notes:',
			'- 数据库: SQLite [db="sqlite"] — 本地文件',
		].join('\n');
		const parsed = parseAskToolResult(result);
		expect(parsed.data).toEqual({ db: 'sqlite', tags: ['a', 'b'], n: 3 });
		expect(parsed.notes).toEqual([
			{
				question: '数据库',
				option: 'SQLite',
				name: 'db',
				value: '"sqlite"',
				text: '本地文件',
			},
		]);
	});

	it('识别超时与取消', () => {
		expect(parseAskToolResult("No answer before the timeout; submitted the form's current values:\n{}").timedOut).toBe(true);
		expect(parseAskToolResult('Ask cancelled by the user.').cancelled).toBe(true);
	});
});

describe('AskToolResult', () => {
	it('渲染字段答案与备注', () => {
		render(
			<I18nProvider>
				<AskToolResult
					pending={false}
					result={'User answers:\n{\n  "db": "sqlite",\n  "tags": ["a","b"]\n}\nOption notes:\n- 数据库: SQLite [db="sqlite"] — 本地文件'}
				/>
			</I18nProvider>,
		);
		expect(screen.getByText('表单回答')).toBeInTheDocument();
		expect(screen.getByText('db')).toBeInTheDocument();
		expect(screen.getByText('sqlite')).toBeInTheDocument();
		expect(screen.getByText('a, b')).toBeInTheDocument();
		expect(screen.getByText('本地文件')).toBeInTheDocument();
	});
});

describe('AskToolResult with original form', () => {
	it('按原始表单回显题目与选中项标签', () => {
		render(
			<I18nProvider>
				<AskToolResult
					pending={false}
					html={`
						<form>
							<fieldset><legend>数据库</legend>
								<label><input type="radio" name="db" value="sqlite"> SQLite</label>
								<label><input type="radio" name="db" value="pg"> PostgreSQL</label>
							</fieldset>
							<label>部署环境 <input type="text" name="env"></label>
						</form>
					`}
					result={'User answers:\n{\n  "db": "sqlite",\n  "env": "prod"\n}'}
				/>
			</I18nProvider>,
		);
		expect(screen.getByText('数据库')).toBeInTheDocument();
		expect(screen.getByText('SQLite')).toBeInTheDocument();
		expect(screen.getByText('部署环境')).toBeInTheDocument();
		expect(screen.getByText('prod')).toBeInTheDocument();
		// info 题目还原后不再回显原始字段名
		expect(screen.queryByText('db')).not.toBeInTheDocument();
	});

	it('表单无法还原时回退字段名回显', () => {
		render(
			<I18nProvider>
				<AskToolResult
					pending={false}
					html={'<p>no form here</p>'}
					result={'User answers:\n{\n  "db": "sqlite"\n}'}
				/>
			</I18nProvider>,
		);
		expect(screen.getByText('db')).toBeInTheDocument();
		expect(screen.getByText('sqlite')).toBeInTheDocument();
	});
});

describe('buildAskQuestionText', () => {
	it('按命名字段顺序拼接问题', () => {
		const request = makeRequest(`
			<form>
				<fieldset><legend>存储</legend>
					<label><input type="radio" name="db" value="a"> A</label>
					<label><input type="radio" name="db" value="b"> B</label>
				</fieldset>
				<label>数量 <input type="number" name="n"></label>
			</form>
		`);
		expect(buildAskQuestionText(request)).toBe('存储\n数量');
	});
});

describe('AskToolResult timeout', () => {
	it('超时结果仍展示已提交字段', () => {
		render(
			<I18nProvider>
				<AskToolResult
					pending={false}
					result={"No answer before the timeout; submitted the form's current values:\n{\n  \"pick\": \"A\"\n}"}
				/>
			</I18nProvider>,
		);
		expect(screen.getByText('超时提交')).toBeInTheDocument();
		expect(screen.getByText('pick')).toBeInTheDocument();
		expect(screen.getByText('A')).toBeInTheDocument();
	});
});