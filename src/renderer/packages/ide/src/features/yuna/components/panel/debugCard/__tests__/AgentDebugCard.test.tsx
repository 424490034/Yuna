// info AgentDebugCard 渲染 smoke 测试：各分组最小块断言关键内容出现 + 失败态徽标

import { render } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../../agent-chat/src/i18n/I18nContext';
import { AgentDebugCard } from '../../../../../../../../agent-chat/src/components/panel/debugCard/AgentDebugCard';
import type { DebugViewBlock } from '../../../../../../../../agent-chat/src/components/panel/debugCard/types';

/** 构造最小块 */
function makeBlock(overrides: Partial<DebugViewBlock>): DebugViewBlock {
  return {
    id: 'dbg-1',
    kind: 'text',
    action: 'output',
    ok: true,
    summary: 'output hello',
    payload: null,
    fallbackText: 'hello debug',
    ...overrides,
  };
}

/** 带 I18nProvider 渲染 */
function renderWithI18n(ui: React.ReactElement) {
  return render(<I18nProvider>{ui}</I18nProvider>);
}

describe('AgentDebugCard', () => {
  /** text 分组：fallbackText 直出 */
  it('text 分组渲染 fallbackText', () => {
    const { container } = renderWithI18n(<AgentDebugCard block={makeBlock({})} />);
    expect(container.textContent).toContain('hello debug');
  });

  /** inspect 分组：变量三列渲染 */
  it('inspect 分组渲染变量行', () => {
    const block = makeBlock({
      kind: 'inspect',
      action: 'variables',
      payload: { variables: [{ name: 'count', type: 'number', value: '3' }] },
      fallbackText: '',
    });
    const { container } = renderWithI18n(<AgentDebugCard block={block} />);
    expect(container.textContent).toContain('count');
    expect(container.textContent).toContain('3');
  });

  /** breakpoint 分组：行号与验证状态 */
  it('breakpoint 分组渲染断点行', () => {
    const block = makeBlock({
      kind: 'breakpoint',
      action: 'set_breakpoint',
      payload: { breakpoints: [{ line: 42, verified: true }] },
      fallbackText: '',
    });
    const { container } = renderWithI18n(<AgentDebugCard block={block} />);
    expect(container.textContent).toContain('42');
  });

  /** eval 分组：表达式与结果 */
  it('eval 分组渲染求值结果', () => {
    const block = makeBlock({
      kind: 'eval',
      action: 'evaluate',
      payload: { evaluation: { expression: 'x + 1', result: '42' } },
      fallbackText: '',
    });
    const { container } = renderWithI18n(<AgentDebugCard block={block} />);
    expect(container.textContent).toContain('x + 1');
    expect(container.textContent).toContain('42');
  });

  /** 失败态：失败徽标出现 */
  it('失败态渲染失败徽标', () => {
    const { container } = renderWithI18n(<AgentDebugCard block={makeBlock({ ok: false })} />);
    expect(container.textContent).toContain('失败');
  });

  /** 空结果：空态文案 */
  it('空结果渲染空态文案', () => {
    const { container } = renderWithI18n(<AgentDebugCard block={makeBlock({ fallbackText: '' })} />);
    expect(container.textContent).toContain('（空结果）');
  });
});
