/**
 * @jest-environment jsdom
 */
// info 表单读取/填充测试：页内脚本在 jsdom 中真实执行，验证字段汇总、按名填充与提交
import type { Page } from 'playwright-core';
import {
  FORM_FILL_SOURCE,
  FORM_SUBMIT_SOURCE,
  fillFormFields,
  resolveFormFillEntries,
  submitForm,
  summarizeForms,
  type FormSummary,
} from '../browserForms';
import { FORM_SUMMARY_SOURCE } from '../browserFormsSummarySource';

/** 把页内脚本源码转成可调用函数 */
function source(declaration: string): (...args: unknown[]) => unknown {
  return new Function(`return (${declaration});`)() as (...args: unknown[]) => unknown;
}

/** 补 jsdom 缺失的 CSS.escape，供选择器脚本使用 */
beforeAll(() => {
  const scope = globalThis as unknown as { CSS?: { escape(value: string): string } };
  if (!scope.CSS) {
    scope.CSS = { escape: (value: string) => value.replace(/[^a-zA-Z0-9_-]/g, (char) => `\\${char}`) };
  }
});

/** 构造一个覆盖常见控件的表单 */
function mountForm(): void {
  document.body.innerHTML = `
    <form id="signup" action="/register" method="post">
      <label for="email">Email</label>
      <input id="email" name="email" type="text" value="old@example.com" required />
      <label>Password <input name="password" type="password" value="secret" /></label>
      <select name="plan">
        <option value="free">Free</option>
        <option value="pro" selected>Pro</option>
      </select>
      <input type="checkbox" name="tos" value="yes" />
      <fieldset>
        <legend>色系</legend>
        <input type="radio" name="theme" value="light" checked />
        <input type="radio" name="theme" value="dark" />
      </fieldset>
      <input type="hidden" name="csrf" value="token-1" />
      <button type="submit">Create account</button>
    </form>`;
}

/** 用当前 DOM 执行表达式，模拟页面 evaluate */
const page: Page = {
  evaluate: async (expression: string) => (0, eval)(expression),
} as unknown as Page;

describe('browserForms 页内汇总', () => {
  beforeEach(mountForm);

  it('汇总表单字段、下拉选项、单选组、隐藏域与提交按钮', () => {
    const scan = source(FORM_SUMMARY_SOURCE);
    const summaries = scan(null) as FormSummary[];
    expect(summaries).toHaveLength(1);
    const form = summaries[0]!;
    expect(form.method).toBe('post');
    const byName = new Map(form.fields.map((field) => [field.name, field]));
    expect(byName.get('email')?.label).toBe('Email');
    expect(byName.get('email')?.required).toBe(true);
    expect(byName.get('password')?.value).toBe('********');
    expect(byName.get('plan')?.options?.map((option) => option.value)).toEqual(['free', 'pro']);
    expect(byName.get('plan')?.value).toBe('pro');
    expect(byName.get('theme')?.options?.map((option) => option.value)).toEqual(['light', 'dark']);
    expect(byName.get('theme')?.value).toBe('light');
    expect(form.hidden).toEqual([{ name: 'csrf', value: 'token-1' }]);
    expect(form.submit.map((entry) => entry.text)).toContain('Create account');
  });

  it('summarizeForms 无选择器返回数组，指定选择器返回单表单', async () => {
    const all = await summarizeForms(page);
    expect(Array.isArray(all)).toBe(true);
    expect((all as FormSummary[])[0]?.selector).toBe('#signup');

    const one = await summarizeForms(page, '#signup');
    expect((one as FormSummary).selector).toBe('#signup');

    const missing = await summarizeForms(page, '#nope');
    expect(missing).toBeNull();
  });
});

describe('browserForms 填充与提交', () => {
  beforeEach(mountForm);

  it('按选择器写文本/下拉/勾选并派发结果', async () => {
    const outcomes = await fillFormFields(page, [
      { selector: '#email', value: 'new@example.com' },
      { selector: 'select[name="plan"]', value: 'free' },
      { selector: 'input[name="tos"]', value: true },
      { selector: '#missing', value: 'x' },
    ]);
    expect(outcomes.find((entry) => entry.selector === '#email')?.ok).toBe(true);
    expect((document.querySelector('#email') as HTMLInputElement).value).toBe('new@example.com');
    expect((document.querySelector('select[name="plan"]') as HTMLSelectElement).value).toBe('free');
    expect((document.querySelector('input[name="tos"]') as HTMLInputElement).checked).toBe(true);
    expect(outcomes.find((entry) => entry.selector === '#missing')?.ok).toBe(false);
    expect(outcomes.find((entry) => entry.selector === '#missing')?.error).toBe('not-found');
  });

  it('填充脚本对不存在的下拉选项报 option-not-found', () => {
    const fill = source(FORM_FILL_SOURCE);
    const results = fill([{ selector: 'select[name="plan"]', value: 'enterprise' }]) as {
      ok: boolean;
      error?: string;
    }[];
    expect(results[0]?.ok).toBe(false);
    expect(results[0]?.error).toBe('option-not-found');
  });

  it('resolveFormFillEntries 支持按名/标签映射与数组透传', () => {
    const summaries: FormSummary[] = [
      {
        selector: '#signup',
        action: null,
        method: 'post',
        hidden: [],
        submit: [],
        fields: [
          { selector: '#email', name: 'email', type: 'text', label: 'Email', value: 'x', required: false },
          { selector: '#pwd', name: 'password', type: 'password', label: 'Password', value: '', required: false },
        ],
      },
    ];
    const byName = resolveFormFillEntries(summaries, { email: 'a@b.com', Password: 'p' });
    expect(byName).toEqual([
      { selector: '#email', value: 'a@b.com' },
      { selector: '#pwd', value: 'p' },
    ]);
    const byArray = resolveFormFillEntries(summaries, [{ selector: '#email', value: 5 }]);
    expect(byArray).toEqual([{ selector: '#email', value: '5' }]);
  });

  it('submitForm 调用 requestSubmit 并回传 action/method', async () => {
    const form = document.querySelector('#signup') as HTMLFormElement;
    const submitSpy = jest.fn();
    (form as unknown as { requestSubmit: () => void }).requestSubmit = submitSpy;
    const outcome = await submitForm(page, '#signup');
    expect(submitSpy).toHaveBeenCalledTimes(1);
    expect(outcome.ok).toBe(true);
    expect(outcome.action).toBe('/register');
    expect(outcome.method).toBe('post');
  });

  it('提交脚本对非表单元素返回 no-form', () => {
    const run = source(FORM_SUBMIT_SOURCE);
    expect(run('#missing')).toEqual({ ok: false, error: 'no-form' });
  });
});
