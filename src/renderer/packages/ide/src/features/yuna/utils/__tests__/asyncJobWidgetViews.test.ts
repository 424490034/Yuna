/** asyncJobWidgetViews 测试：四类组件解析与缺失字段降级。 */

import { resolveAsyncJobWidgetViews } from '../../../../../../agent-chat/src/utils/asyncJobWidgetViews';

describe('resolveAsyncJobWidgetViews', () => {
  it('terminal/text/stat/meter 完整数据正常解析', () => {
    const views = resolveAsyncJobWidgetViews([
      { kind: 'terminal', label: '输出', text: '\u001b[32mdone\u001b[0m' },
      { kind: 'text', label: '提示', text: 'done' },
      { kind: 'stat', label: '大小', value: 12, unit: 'B' },
      { kind: 'meter', label: '进度', value: 30, max: 100 },
    ]);
    expect(views.map((view) => view.kind)).toEqual(['terminal', 'text', 'stat', 'meter']);
    expect(views[0]?.text).toContain('\u001b[32m');
    expect(views[2]?.value).toBe(12);
    expect(views[3]?.max).toBe(100);
  });

  it('terminal 无文本时降级', () => {
    const views = resolveAsyncJobWidgetViews([
      { kind: 'terminal', label: '输出', fallbackText: '暂无终端输出。' },
    ]);
    expect(views[0]).toMatchObject({ kind: 'terminal', text: '暂无终端输出。' });
  });

  it('stat 缺少数值时降级文本', () => {
    const views = resolveAsyncJobWidgetViews([
      { kind: 'stat', label: '大小', fallbackText: '输出大小 0 B' },
    ]);
    expect(views[0]).toMatchObject({ kind: 'fallback', text: '输出大小 0 B' });
  });

  it('meter 上限无效时降级文本', () => {
    const views = resolveAsyncJobWidgetViews([
      { kind: 'meter', label: '进度', value: 3, max: 0, fallbackText: '无进度' },
    ]);
    expect(views[0]?.kind).toBe('fallback');
  });

  it('未知类别降级文本且不伪造数值', () => {
    const views = resolveAsyncJobWidgetViews([
      { kind: 'chart', label: '图表', fallbackText: '暂不支持的组件：chart' },
    ]);
    expect(views[0]).toMatchObject({
      kind: 'fallback',
      text: '暂不支持的组件：chart',
    });
    expect(views[0]?.value).toBeUndefined();
  });
});
