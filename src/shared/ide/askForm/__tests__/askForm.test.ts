/**
 * ask 表单解析与数据语义测试：控件归并、默认值、校验、问题文本与答案展示。
 */
import { parseAskForm } from '../parse';
import {
	buildOptionNotes,
	choiceValue,
	coerceFormData,
	coerceOptionNotes,
	stripAskFormMedia,
	defaultFormData,
	fieldError,
	fieldQuestions,
	formAnswers,
	textValue,
} from '../data';
import type { ChoiceField, TextField } from '../types';

/** 解析一个表单并返回模型 */
function form(html: string) {
	return parseAskForm(`<form>${html}</form>`);
}

/** 取第一个选择题字段 */
function choice(model: ReturnType<typeof form>): ChoiceField {
	const field = model.fields.find(
		(candidate): candidate is ChoiceField => candidate.kind === 'choice',
	);
	if (!field) {
		throw new Error('missing choice field');
	}
	return field;
}

/** 取第一个文本字段 */
function text(model: ReturnType<typeof form>): TextField {
	const field = model.fields.find(
		(candidate): candidate is TextField => candidate.kind === 'text',
	);
	if (!field) {
		throw new Error('missing text field');
	}
	return field;
}

describe('parseAskForm', () => {
	it('解析分组、上下文、单选/复选/下拉与文本字段', () => {
		const model = form(`
			<p>会话保存在内存中。</p>
			<fieldset>
				<legend>存储方式</legend>
				<label><input type="radio" name="store" value="sqlite" checked> SQLite</label>
				<label><input type="radio" name="store" value="redis"> Redis</label>
			</fieldset>
			<label><input type="checkbox" name="features" value="a" checked> A</label>
			<label><input type="checkbox" name="features" value="b"> B</label>
			<label>环境 <select name="env"><option value="dev">开发</option><option value="prod" selected>生产</option></select></label>
			<label>天数 <input type="number" name="days" value="30" min="1" max="90" required></label>
			<label>备注 <textarea name="note" placeholder="可空">初始</textarea></label>
			<input type="hidden" name="token" value="t1">
		`);
		expect(model.fields).toHaveLength(5);
		expect(model.hidden).toEqual([['token', 't1']]);
		const store = choice(model);
		expect(store).toMatchObject({ name: 'store', multi: false, select: false, other: true });
		expect(store.options.map((option) => option.value)).toEqual(['sqlite', 'redis']);
		const env = model.fields.find(
			(candidate) => candidate.kind === 'choice' && candidate.name === 'env',
		) as ChoiceField;
		expect(env.select).toBe(true);
		expect(env.options.find((option) => option.checked)?.value).toBe('prod');
		const days = model.fields.find(
			(candidate) => candidate.kind === 'text' && candidate.name === 'days',
		) as TextField;
		expect(days).toMatchObject({ type: 'number', required: true, min: 1, max: 90, value: '30' });
		const note = model.fields.find(
			(candidate) => candidate.kind === 'text' && candidate.name === 'note',
		) as TextField;
		expect(note).toMatchObject({ multiline: true, value: '初始' });
	});

	it('同名单选合并为一个字段，并记录选项间上下文', () => {
		const model = form(`
			<fieldset><legend>选择</legend>
				<label><input type="radio" name="pick" value="a" checked> A</label>
				<p>选项说明</p>
				<label><input type="radio" name="pick" value="b"> B</label>
			</fieldset>
		`);
		const pick = choice(model);
		expect(pick.options).toHaveLength(2);
		expect(model.sections[0]?.blocks).toEqual(
			expect.arrayContaining([
				expect.objectContaining({ kind: 'field', optionsEnd: 2 }),
			]),
		);
	});

	it('已有 Other 选项时不再自动追加', () => {
		const model = form(`
			<label><input type="radio" name="pick" value="a"> A</label>
			<label><input type="radio" name="pick" value="other"> Other</label>
		`);
		expect(choice(model).other).toBe(false);
	});

	it('单选项也追加 Other（选择题默认允许自由输入）', () => {
		const model = form('<label><input type="radio" name="pick" value="a"> A</label>');
		expect(choice(model).other).toBe(true);
	});

	it('下拉框默认追加 Other', () => {
		const model = form(
			'<label>环境 <select name="env"><option>开发</option><option>生产</option></select></label>',
		);
		expect(choice(model).other).toBe(true);
	});

	it('支持 label[for] 与 aria-label 作为控件标签', () => {
		const model = form(`
			<label for="name">姓名</label><input id="name" name="name">
			<input name="email" aria-label="邮箱">
		`);
		expect(text(model).label[0]?.text).toBe('姓名');
		const email = model.fields.find((field) => field.name === 'email') as TextField;
		expect(email.label[0]?.text).toBe('邮箱');
	});

	it('无标签时回退字段名', () => {
		const model = form('<input name="sentry_dsn">');
		expect(text(model).label[0]?.text).toBe('sentry dsn');
	});

	it('输出上下文区块：列表、代码块、表格与图片', () => {
		const model = form(`
			<ul><li>一</li><li>二</li></ul>
			<pre>line1
line2</pre>
			<table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table>
			<img src="docs/a.png" alt="架构">
			<svg viewBox="0 0 10 10"><title>图</title></svg>
		`);
		const kinds = model.sections[0]?.blocks.map((block) => block.kind);
		expect(kinds).toEqual(expect.arrayContaining(['list', 'pre', 'table', 'image', 'svg']));
	});
});

describe('ask 表单数据语义', () => {
	it('默认值包含隐藏字段、预选选项与预填文本', () => {
		const model = form(`
			<input type="hidden" name="token" value="t1">
			<label><input type="radio" name="pick" value="a" checked> A</label>
			<label><input type="radio" name="pick" value="b"> B</label>
			<label><input type="checkbox" name="tags" value="x" checked> X</label>
			<label><input type="checkbox" name="tags" value="y" checked> Y</label>
			<label>数量 <input type="number" name="n" value="3"></label>
		`);
		expect(defaultFormData(model)).toEqual({
			token: 't1',
			pick: 'a',
			tags: ['x', 'y'],
			n: 3,
		});
	});

	it('单选返回字符串，多选返回数组，其他自由输入覆盖单选值', () => {
		const model = form(`
			<label><input type="radio" name="single" value="a"> A</label>
			<label><input type="radio" name="single" value="b"> B</label>
			<label><input type="checkbox" name="multi" value="x"> X</label>
			<label><input type="checkbox" name="multi" value="y"> Y</label>
		`);
		const fields = model.fields.filter(
			(candidate): candidate is ChoiceField => candidate.kind === 'choice',
		);
		const single = fields.find((field) => field.name === 'single') as ChoiceField;
		const multi = fields.find((field) => field.name === 'multi') as ChoiceField;
		expect(choiceValue(single, new Set([0]))).toBe('a');
		expect(choiceValue(single, new Set(), ' 自定义 ')).toBe('自定义');
		expect(choiceValue(multi, new Set([0, 1]))).toEqual(['x', 'y']);
		expect(choiceValue(multi, new Set([0]), 'z')).toEqual(['x', 'z']);
	});

	it('数字文本分段转数字', () => {
		const model = form('<label>数量 <input type="number" name="n"></label>');
		expect(textValue(text(model), '12')).toBe(12);
		expect(textValue(text(model), '')).toBe('');
		expect(textValue(text(model), 'abc')).toBe('abc');
	});

	it('校验必填、数字范围、长度、邮箱、URL 与正则', () => {
		const model = form(`
			<label>数量 <input type="number" name="n" min="1" max="3" required></label>
			<label>邮箱 <input type="email" name="mail"></label>
			<label>主页 <input type="url" name="url"></label>
			<label>编码 <input name="code" pattern="[A-Z]{2}"></label>
			<label><input type="radio" name="pick" value="a" required> 单选 A</label>
			<label><input type="radio" name="pick" value="b"> 单选 B</label>
		`);
		const byName = (name: string) =>
			model.fields.find((field) => field.name === name) as TextField | ChoiceField;
		expect(fieldError(byName('n'), undefined)).toBe('Required');
		expect(fieldError(byName('n'), 4)).toBe('Must be at most 3');
		expect(fieldError(byName('n'), 2)).toBeUndefined();
		expect(fieldError(byName('mail'), 'a@b')).toBeUndefined();
		expect(fieldError(byName('mail'), 'bad')).toBe('Enter an email address');
		expect(fieldError(byName('url'), 'https://x.y')).toBeUndefined();
		expect(fieldError(byName('url'), 'x')).toBe('Enter a full URL');
		expect(fieldError(byName('code'), 'ab')).toContain('Must match');
		expect(fieldError(byName('code'), 'AB')).toBeUndefined();
		expect(fieldError(byName('pick'), undefined)).toBe('Required');
	});

	it('问题文本回退顺序：前文、分组标题、字段名', () => {
		const model = form(`
			<fieldset>
				<legend>分组</legend>
				<label><input type="radio" name="section" value="a"> A</label>
				<label><input type="radio" name="section" value="b"> B</label>
				<p>前文问题</p>
				<label><input type="radio" name="own" value="x"> 自身</label>
				<label><input type="radio" name="own" value="y"> 自身2</label>
				<input name="bare">
			</fieldset>
		`);
		const questions = fieldQuestions(model);
		const section = model.fields.find((field) => field.name === 'section');
		const own = model.fields.find((field) => field.name === 'own');
		const bare = model.fields.find((field) => field.name === 'bare');
		expect(section && questions.get(section)).toBe('分组');
		expect(own && questions.get(own)).toBe('前文问题');
		expect(bare && questions.get(bare)).toBe('bare');
	});

	it('答案展示把选项值映射回标签', () => {
		const model = form(`
			<p>选择</p>
			<label><input type="radio" name="pick" value="a"> 甲</label>
			<label><input type="radio" name="pick" value="b"> 乙</label>
			<label>备注 <input name="note" value="hi"></label>
		`);
		expect(formAnswers(model, { pick: 'b', note: 'hi' })).toEqual([
			{ name: 'pick', question: '选择', answer: '乙' },
			{ name: 'note', question: '备注', answer: 'hi' },
		]);
	});

	it('备注按字段与选项值汇总', () => {
		const model = form(`
			<p>选择</p>
			<label><input type="radio" name="pick" value="a"> 甲</label>
			<label><input type="radio" name="pick" value="b"> 乙</label>
		`);
		const notes = new Map([['pick\0b', '补充说明']]);
		expect(buildOptionNotes(model, notes)).toEqual([
			{
				name: 'pick',
				question: '选择',
				option: '乙',
				value: 'b',
				text: '补充说明',
			},
		]);
	});
});

describe('ask 表单外部载荷归一化', () => {
	it('保留字符串/数字/字符串数组并过滤空值', () => {
		expect(
			coerceFormData({
				a: 'ok',
				b: 123,
				c: { d: 1 },
				d: null,
				e: ['x', ''],
				f: [],
			}),
		).toEqual({ a: 'ok', b: 123, e: ['x'] });
		expect(coerceFormData(['x'])).toEqual({});
		expect(coerceFormData('bad')).toEqual({});
	});

	it('备注仅保留完整字段', () => {
		expect(
			coerceOptionNotes([
				{ name: 'q', question: '问', option: 'A', value: 'a', text: ' 备注 ' },
				{ name: 'q', option: '', text: 'x' },
				{ name: 'q', option: 'B', text: '' },
				{ name: '', option: 'C', text: 'y' },
				'bad',
			]),
		).toEqual([{ name: 'q', question: '问', option: 'A', value: 'a', text: '备注' }]);
	});
});
describe('stripAskFormMedia', () => {
	it('移除内联图片数据并保留错误占位', () => {
		const model = parseAskForm(
			[
				'<form>',
				'<img src="data:image/png;base64,AAAA" alt="图">',
				'<svg viewBox="0 0 10 10"><title>图</title></svg>',
				'</form>',
			].join(''),
		);
		const withMedia = {
			...model,
			sections: [
				{
					...model.sections[0]!,
					blocks: model.sections[0]!.blocks.map((block) =>
						block.kind === 'svg' ? { ...block, dataUrl: 'data:image/svg+xml;base64,AAAA' } : block,
					),
				},
			],
		};
		const stripped = stripAskFormMedia(withMedia);
		const blocks = stripped.sections[0]?.blocks ?? [];
		const image = blocks.find((block) => block.kind === 'image');
		const svg = blocks.find((block) => block.kind === 'svg');
		expect(image?.kind === 'image' && image.src).toBe('');
		expect(image?.kind === 'image' && image.error).toBeTruthy();
		expect(svg?.kind === 'svg' && svg.dataUrl).toBeUndefined();
		expect(svg?.kind === 'svg' && svg.error).toBeTruthy();
	});
});