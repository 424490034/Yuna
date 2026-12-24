// info 会话面板活动分区测试：登记订阅、图标 keyed 槽位、折叠、停止两次确认与卸载释放
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { SessionActivityPanel } from '../../../../../../../agent-chat/src/components/panel/SessionActivityPanel';
import { createTranslate } from '../../../../../../../agent-chat/src/i18n';
import { createSnapshotStore } from '../../../../../../../agent-chat/src/extensions/dshRuntime/dshClientStoreBridge';
import {
  sessionPanelActivityHub,
  type DshSessionPanelActivityItem,
} from '../../../../../../../agent-chat/src/extensions/dshRuntime/dshSessionPanelActivityHub';
import { pluginSlotRegistry } from '../../../../../../../agent-chat/src/extensions/pluginSlotsCore';

const t = createTranslate('zh-CN');

/** 构造一条活动项 */
function makeItem(id: string, overrides: Partial<DshSessionPanelActivityItem> = {}): DshSessionPanelActivityItem {
  return {
    id,
    status: 'running',
    text: `应用 ${id}`,
    time: 1000,
    ...overrides,
  };
}

describe('SessionActivityPanel', () => {
  beforeEach(() => {
    sessionPanelActivityHub.dispose();
  });

  afterEach(() => {
    cleanup();
    act(() => {
      sessionPanelActivityHub.dispose();
    });
  });

  it('登记活动源并按会话观察条目，卸载后释放持有', () => {
    const store = createSnapshotStore<readonly DshSessionPanelActivityItem[]>([]);
    const dispose = sessionPanelActivityHub.register({
      id: 'computer-use-apps',
      order: 400,
      title: () => '电脑控制',
      observe: () => store,
    });
    const view = render(<SessionActivityPanel threadId="thread-1" t={t} />);
    expect(screen.queryByText('电脑控制')).toBeNull();
    act(() => {
      store.update(() => [makeItem('app-1', { text: '记事本', status: 'running', time: Date.now() })]);
    });
    expect(screen.getByText('电脑控制')).toBeTruthy();
    expect(screen.getByText('记事本')).toBeTruthy();
    expect(screen.getByText('1')).toBeTruthy();
    act(() => {
      view.unmount();
      dispose();
    });
  });

  it('活动图标槽位按活动 id 渲染', () => {
    const disposeActivity = sessionPanelActivityHub.register({
      id: 'computer-use-apps',
      order: 400,
      title: () => '电脑控制',
      observe: () => createSnapshotStore<readonly DshSessionPanelActivityItem[]>([makeItem('app-1')]),
    });
    const disposeSlot = pluginSlotRegistry.register({
      slotId: 'conversation.session.panel.activity.icon',
      pluginId: 'test-plugin',
      priority: 0,
      order: 0,
      kind: 'keyed',
      cellKey: 'computer-use-apps',
      renderer: () => <span data-testid="cua-activity-icon">icon</span>,
    });
    render(<SessionActivityPanel threadId="thread-1" t={t} />);
    expect(screen.getByTestId('cua-activity-icon')).toBeTruthy();
    cleanup();
    disposeSlot();
    disposeActivity();
  });

  it('超过四个进行中项时折叠，点击后展开全部', () => {
    const items = Array.from({ length: 6 }, (_, index) =>
      makeItem(`app-${index}`, { time: 1000 + index }),
    );
    const dispose = sessionPanelActivityHub.register({
      id: 'computer-use-apps',
      order: 400,
      title: () => '电脑控制',
      observe: () => createSnapshotStore<readonly DshSessionPanelActivityItem[]>(items),
    });
    render(<SessionActivityPanel threadId="thread-1" t={t} />);
    expect(screen.getAllByText(/^应用 app-/)).toHaveLength(4);
    fireEvent.click(screen.getByText('展开其余'));
    expect(screen.getAllByText(/^应用 app-/)).toHaveLength(6);
    cleanup();
    dispose();
  });

  it('停止按钮两次点击才触发回调，异步等待期间展示停止中', async () => {
    const onStop = jest.fn(
      () => new Promise<void>((resolve) => {
        setTimeout(resolve, 10);
      }),
    );
    const dispose = sessionPanelActivityHub.register({
      id: 'computer-use-apps',
      order: 400,
      title: () => '电脑控制',
      observe: () =>
        createSnapshotStore<readonly DshSessionPanelActivityItem[]>([
          makeItem('app-1', { status: 'running', onStop, time: Date.now() }),
        ]),
    });
    render(<SessionActivityPanel threadId="thread-1" t={t} />);
    const stopButton = screen.getByTitle('停止');
    fireEvent.click(stopButton);
    expect(onStop).not.toHaveBeenCalled();
    const armedButton = screen.getByTitle('再次点击确认停止');
    await act(async () => {
      fireEvent.click(armedButton);
    });
    expect(onStop).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('停止中…')).toBeTruthy();
    cleanup();
    dispose();
  });
});
