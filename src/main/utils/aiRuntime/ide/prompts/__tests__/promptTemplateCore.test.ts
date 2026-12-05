/**
 * promptTemplateCore — 极简条件模板渲染器单测。
 * 覆盖：变量、if/else/unless、each、has 工具门控、when 比较、嵌套、未知块兜底。
 */

import { parsePromptTemplate, renderPromptTemplate } from '../promptTemplateCore';

describe('renderPromptTemplate 变量与条件', () => {
  it('变量插值，缺失变量渲染为空串', () => {
    const out = renderPromptTemplate('A={{a}} B={{missing}}', { a: 'x' });
    expect(out).toBe('A=x B=');
  });

  it('标量输出，数组/对象渲染为空串', () => {
    expect(renderPromptTemplate('{{n}}|{{flag}}|{{arr}}|{{obj}}', {
      n: 3,
      flag: true,
      arr: [1, 2],
      obj: { k: 1 },
    })).toBe('3|true||');
  });

  it('if/else 与 unless', () => {
    const tpl = '{{#if on}}Y{{else}}N{{/if}}-{{#unless on}}U{{/unless}}';
    expect(renderPromptTemplate(tpl, { on: true })).toBe('Y-');
    expect(renderPromptTemplate(tpl, { on: false })).toBe('N-U');
  });

  it('空数组/空串按假值处理', () => {
    const tpl = '{{#if s}}S{{/if}}{{#if list}}L{{/if}}';
    expect(renderPromptTemplate(tpl, { s: '  ', list: [] })).toBe('');
  });
});

describe('renderPromptTemplate each 与内建块', () => {
  it('each 渲染项字段、this 与 @index', () => {
    const tpl = '{{#each skills}}- {{name}}: {{description}} #{{@index}}\n{{/each}}';
    const out = renderPromptTemplate(tpl, {
      skills: [
        { name: 'a', description: 'A' },
        { name: 'b', description: 'B' },
      ],
    });
    expect(out).toBe('- a: A #0\n- b: B #1');
  });

  it('each 标量数组用 this', () => {
    const tpl = '{{#each files}}<{{this}}>{{/each}}';
    expect(renderPromptTemplate(tpl, { files: ['x', 'y'] })).toBe('<x><y>');
  });

  it('has 任一工具存在即为真', () => {
    const tpl = '{{#has tools "grep" "glob"}}has-search{{/has}}{{#has tools "bash"}}has-bash{{/has}}';
    expect(renderPromptTemplate(tpl, { tools: ['grep'] })).toBe('has-search');
  });

  it('when == 与 !=', () => {
    const tpl = '{{#when bias "==" "gated"}}G{{else}}O{{/when}}/{{#when bias "!=" "gated"}}N{{/when}}';
    expect(renderPromptTemplate(tpl, { bias: 'gated' })).toBe('G/');
    expect(renderPromptTemplate(tpl, { bias: 'eager' })).toBe('O/N');
  });

  it('嵌套块与未知块按 if 兜底', () => {
    const tpl =
      '{{#if outer}}{{#has tools "read"}}{{#if inner}}IN{{else}}MID{{/if}}{{/has}}{{/if}}|{{#unknown inner}}K{{/unknown}}';
    expect(renderPromptTemplate(tpl, { outer: true, inner: true, tools: ['read'] })).toBe('IN|K');
    expect(renderPromptTemplate(tpl, { outer: true, inner: false, tools: ['read'] })).toBe('MID|');
  });
});

describe('renderPromptTemplate 规范化', () => {
  it('折叠多余空行并去除首尾空白', () => {
    const out = renderPromptTemplate('\n\nA\n\n\n\nB\n\n', {});
    expect(out).toBe('A\n\nB');
  });

  it('点号路径深度取值', () => {
    const out = renderPromptTemplate('{{toolRefs.read}}/{{nested.deep.value}}', {
      toolRefs: { read: 'read' },
      nested: { deep: { value: 'v' } },
    });
    expect(out).toBe('read/v');
  });

  it('解析器对未闭合标签不抛错', () => {
    expect(() => parsePromptTemplate('{{#if a}}no-close')).not.toThrow();
    expect(renderPromptTemplate('{{#if a}}no-close', { a: true })).toBe('no-close');
  });
});
