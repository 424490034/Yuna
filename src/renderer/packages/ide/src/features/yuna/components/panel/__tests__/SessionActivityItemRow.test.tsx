// info 会话活动行细节用例：状态槽位、详情/内容/动作 keyed 槽位、悬停标题、停止确认与 goto 跳转
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createTranslate } from '../../../../../../../agent-chat/src/i18n';
import { pluginSlotRegistry } from '../../../../../../../agent-chat/src/extensions/pluginSlotsCore';
import { SessionActivityItemRow } from '../../../../../../../agent-chat/src/components/panel/SessionActivityItemRow';
import type { SessionActivityItem } from '../../../../../../../agent-chat/src/components/panel/sessionActivityModel';

const t = createTranslate('zh-CN');

/** 构造一条活动项 */
function makeItem(
  id: string,
  overrides: Partial<SessionActivityItem> = {},
): SessionActivityItem {
  return {
    id,
    status: 'running',
    text: `应用 ${id}`,
    time: 1000,
    ...overrides,
  };
}

/** 渲染单行（默认参数可覆盖） */
function renderRow(options: {
  item: SessionActivityItem;
  expanded?: boolean;
  stopping?: boolean;
  stopState?: 'idle' | 'armed' | 'failed';
  now?: number;
  onToggleExpand?: () => void;
  onPressStop?: () => void;
  onDisarmStop?: () => void;
  dismissOverlay?: () => void;
  activityId?: string;
}) {
  const activityId = options.activityId ?? 'computer-use-apps';
  return render(
    <SessionActivityItemRow
      activityId={activityId}
      item={options.item}
      threadId="thread-1"
      workspaceRoot={null}
      expanded={options.expanded ?? false}
      stopping={options.stopping ?? false}
      stopState={options.stopState ?? 'idle'}
      now={options.now ?? 1000}
      t={t}
      onToggleExpand={options.onToggleExpand ?? (() => undefined)}
      onPressStop={options.onPressStop ?? (() => undefined)}
      onDisarmStop={options.onDisarmStop ?? (() => undefined)}
      dismissOverlay={options.dismissOverlay ?? (() => undefined)}
    />,
  );
}

describe('SessionActivityItemRow', () => {
  afterEach(() => {
    cleanup();
  });

  it('渲染状态属性、日期时间与详情悬停标题', () => {
    const { container } = renderRow({
      item: makeItem('app-1', {
        status: 'failed',
        text: '渲染失败',
        time: 10000,
        details: {
          title: '导出图片',
          statusText: '已中止',
          description: ['渲染管线错误', '重试后可继续'],
          usage: { tokens: 12345, durationMs: 125000 },
        },
      }),
      now: 70000,
    });
    const row = container.querySelector('[data-activity-row="app-1"]');
    expect(row?.getAttribute('data-activity-status')).toBe('failed');
    expect(container.querySelector('[data-activity-item="app-1"]')).toBeTruthy();
    expect(screen.getByText('渲染失败')).toBeTruthy();
    expect(container.querySelector('[data-activity-time]')?.textContent).toBe('1 分钟前');
    expect(screen.getByLabelText('已中止')).toBeTruthy();
    const body = container.querySelector('.ref-session-activity-row-body');
    expect(body?.getAttribute('title')).toBe(
      ['导出图片', '已中止', '渲染管线错误', '重试后可继续', '12.3K tok', '2 分 5 秒'].join('\n'),
    );
  });

  it('展开型行渲染 aria-expanded、箭头与内容槽位', () => {
    const onToggleExpand = jest.fn();
    const { container, rerender } = renderRow({
      item: makeItem('app-1', { action: { kind: 'expand' } }),
      onToggleExpand,
    });
    const body = container.querySelector('.ref-session-activity-row-body') as HTMLElement;
    expect(body.tagName).toBe('BUTTON');
    expect(body.getAttribute('aria-expanded')).toBe('false');
    expect(container.querySelector('[data-activity-content]')).toBeNull();
    fireEvent.click(body);
    expect(onToggleExpand).toHaveBeenCalledTimes(1);

    rerender(
      <SessionActivityItemRow
        activityId="computer-use-apps"
        item={makeItem('app-1', { action: { kind: 'expand' } })}
        threadId="thread-1"
        workspaceRoot={null}
        expanded
        stopping={false}
        stopState="idle"
        now={1000}
        t={t}
        onToggleExpand={onToggleExpand}
        onPressStop={() => undefined}
        onDisarmStop={() => undefined}
        dismissOverlay={() => undefined}
      />,
    );
    expect(
      container.querySelector('[data-activity-content="app-1"]'),
    ).toBeTruthy();
    expect(
      container.querySelector('.ref-session-activity-chevron')?.getAttribute('class'),
    ).toContain('is-open');
  });

  it('goto 行点击执行跳转并关闭浮层', () => {
    const onClick = jest.fn();
    const dismissOverlay = jest.fn();
    const { container } = renderRow({
      item: makeItem('app-1', { action: { kind: 'goto', onClick } }),
      dismissOverlay,
    });
    fireEvent.click(container.querySelector('.ref-session-activity-row-body') as HTMLElement);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(dismissOverlay).toHaveBeenCalledTimes(1);
    expect(container.querySelector('.ref-session-activity-goto')).toBeTruthy();
  });

  it('停止按钮按 armed/failed/stopping 展示，移出解除确认', () => {
    const onPressStop = jest.fn();
    const onDisarmStop = jest.fn();
    const { container, rerender } = renderRow({
      item: makeItem('app-1', { status: 'running', onStop: async () => undefined }),
      stopState: 'armed',
      onPressStop,
      onDisarmStop,
    });
    const stop = container.querySelector('[data-stop-state="armed"]') as HTMLElement;
    expect(stop.getAttribute('title')).toBe('再次点击确认停止');
    expect(screen.getByText('停止')).toBeTruthy();
    fireEvent.click(stop);
    expect(onPressStop).toHaveBeenCalledTimes(1);
    fireEvent.pointerLeave(container.querySelector('[data-activity-row="app-1"]') as HTMLElement);
    expect(onDisarmStop).toHaveBeenCalledTimes(1);

    rerender(
      <SessionActivityItemRow
        activityId="computer-use-apps"
        item={makeItem('app-1', { status: 'running', onStop: async () => undefined })}
        threadId="thread-1"
        workspaceRoot={null}
        expanded={false}
        stopping
        stopState="failed"
        now={1000}
        t={t}
        onToggleExpand={() => undefined}
        onPressStop={onPressStop}
        onDisarmStop={onDisarmStop}
        dismissOverlay={() => undefined}
      />,
    );
    const failed = container.querySelector('[data-stop-state="failed"]') as HTMLButtonElement;
    expect(failed.getAttribute('title')).toBe('停止失败');
    expect(failed.disabled).toBe(true);
    expect(container.querySelector('[data-activity-time]')?.textContent).toBe('停止中…');
  });

  it('已结束条目不再渲染停止按钮；自定义图标走 img 且无障碍隐藏', () => {
    const { container, rerender } = renderRow({
      item: makeItem('app-1', { status: 'done', onStop: async () => undefined }),
    });
    expect(container.querySelector('[data-stop-state]')).toBeNull();

    rerender(
      <SessionActivityItemRow
        activityId="computer-use-apps"
        item={makeItem('app-1', { icon: 'data:image/png;base64,AA==' })}
        threadId="thread-1"
        workspaceRoot={null}
        expanded={false}
        stopping={false}
        stopState="idle"
        now={1000}
        t={t}
        onToggleExpand={() => undefined}
        onPressStop={() => undefined}
        onDisarmStop={() => undefined}
        dismissOverlay={() => undefined}
      />,
    );
    const icon = container.querySelector('[data-activity-item-icon]') as HTMLImageElement;
    expect(icon.getAttribute('src')).toBe('data:image/png;base64,AA==');
    expect(icon.getAttribute('aria-hidden')).toBe('true');
  });

  it('状态/详情/内容/动作四类 keyed 槽位按活动 id 渲染', () => {
    const disposers: Array<() => void> = [];
    act(() => {
      disposers.push(
      pluginSlotRegistry.register({
        slotId: 'conversation.session.panel.activity.item.status',
        pluginId: 'test-row',
        priority: 0,
        order: 0,
        kind: 'keyed',
        cellKey: 'computer-use-apps',
        renderer: () => <span data-testid="row-status-slot">status</span>,
      }),
      pluginSlotRegistry.register({
        slotId: 'conversation.session.panel.activity.item.details',
        pluginId: 'test-row',
        priority: 0,
        order: 0,
        kind: 'keyed',
        cellKey: 'computer-use-apps',
        renderer: () => <span data-testid="row-details-slot">details</span>,
      }),
      pluginSlotRegistry.register({
        slotId: 'conversation.session.panel.activity.item.actions',
        pluginId: 'test-row',
        priority: 0,
        order: 0,
        kind: 'keyed',
        cellKey: 'computer-use-apps',
        renderer: () => <span data-testid="row-actions-slot">actions</span>,
      }),
      pluginSlotRegistry.register({
        slotId: 'conversation.session.panel.activity.item.content',
        pluginId: 'test-row',
        priority: 0,
        order: 0,
        kind: 'keyed',
        cellKey: 'computer-use-apps',
        renderer: () => <span data-testid="row-content-slot">content</span>,
      }),
      );
    });
    try {
      renderRow({ item: makeItem('app-1', { action: { kind: 'expand' } }), expanded: true });
      expect(screen.getByTestId('row-status-slot')).toBeTruthy();
      expect(screen.getByTestId('row-details-slot')).toBeTruthy();
      expect(screen.getByTestId('row-actions-slot')).toBeTruthy();
      expect(screen.getByTestId('row-content-slot')).toBeTruthy();
      expect(screen.queryByTestId('row-status-slot')?.closest('[data-activity-status-slot]')).toBeTruthy();
    } finally {
      act(() => {
        for (const dispose of disposers) {
          dispose();
        }
      });
    }
  });
});
