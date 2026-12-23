// info 底栏面板视图显隐上报单测：活动 tab 切换与面板关闭时向视图宿主桥同步显隐

import { fireEvent, render, screen } from '@testing-library/react';
import * as ideViewHostBridge from '../../../../../../../../agent-chat/src/utils/ideViewHostBridge';
import { EditorBottomPanel } from '../EditorBottomPanel';
import { pluginSlotRegistry } from '../../../../../../../../agent-chat/src/extensions/pluginSlotsCore';

/** 国际化桩：直接返回键名便于按文案定位 tab */
const t = (key: string) => key;

jest.mock('../../PtyTerminalView', () => ({
  PtyTerminalView: () => null,
}));

jest.mock('../../../menus/NewTerminalMenu', () => ({
  NewTerminalMenu: () => null,
}));

jest.mock('../../../../../../../../agent-chat/src/components/common/icons', () => ({
  IconCloseSmall: () => null,
  IconPlus: () => null,
}));

jest.mock('../../../debugDock/DebugDockPanel', () => ({
  DebugDockPanel: () => null,
}));

jest.mock('../../panels/ProblemsPanel', () => ({
  ProblemsPanel: () => null,
}));

jest.mock('../../panels/OutputPanel', () => ({
  OutputPanel: () => null,
}));

jest.mock('../../../../../../../../agent-chat/src/utils/acpStreamStore', () => ({
  getAcpVisibleThreadId: () => null,
  subscribeAcpStream: () => () => undefined,
}));

jest.mock('../../../../../../../../agent-chat/src/utils/localStore', () => ({
  readLocal: () => undefined,
  writeLocal: () => undefined,
}));

jest.mock('../../../../../../../../agent-chat/src/hooks/useEditorTabs', () => ({
  EDITOR_TERMINAL_H_MIN: 120,
  EDITOR_TERMINAL_H_MAX_RATIO: 0.5,
}));

/** 渲染底栏面板（会话列表为空，覆盖 tab 切换路径） */
function renderPanel() {
  return render(
    <EditorBottomPanel
      t={t}
      heightPx={220}
      beginResize={() => undefined}
      sessions={[]}
      activeSessionId={null}
      selectSession={() => undefined}
      closeSession={() => undefined}
      appendTerminal={() => undefined}
      onNewMiseTerminal={() => undefined}
      closePanel={() => undefined}
      onSessionExit={() => undefined}
      folders={[]}
      workspace={null}
      onOpenProblem={() => undefined}
    />,
  );
}

describe('EditorBottomPanel 视图显隐上报', () => {
  let notifySpy: jest.SpyInstance;

  beforeEach(() => {
    notifySpy = jest.spyOn(ideViewHostBridge, 'notifyIdeViewVisibility').mockImplementation(() => undefined);
  });

  afterEach(() => {
    pluginSlotRegistry.dispose('test:devtools');
    notifySpy.mockRestore();
  });

  it('挂载时仅默认终端视图可见', () => {
    renderPanel();

    expect(notifySpy).toHaveBeenCalledWith(ideViewHostBridge.IDE_VIEW_ID_TERMINAL, true);
    expect(notifySpy).toHaveBeenCalledWith(ideViewHostBridge.IDE_VIEW_ID_OUTPUT, false);
    expect(notifySpy).toHaveBeenCalledWith(ideViewHostBridge.IDE_VIEW_ID_PROBLEMS, false);
    expect(notifySpy).toHaveBeenCalledWith(ideViewHostBridge.IDE_VIEW_ID_DEBUG, false);
  });

  it('切换输出 tab 后输出视图可见、终端不可见', () => {
    renderPanel();
    notifySpy.mockClear();

    fireEvent.click(screen.getByRole('tab', { name: 'app.panelOutput' }));

    expect(notifySpy).toHaveBeenCalledWith(ideViewHostBridge.IDE_VIEW_ID_OUTPUT, true);
    expect(notifySpy).toHaveBeenCalledWith(ideViewHostBridge.IDE_VIEW_ID_TERMINAL, false);
  });

  it('面板卸载时全部视图上报不可见', () => {
    const { unmount } = renderPanel();
    notifySpy.mockClear();

    unmount();

    expect(notifySpy).toHaveBeenCalledTimes(4);
    for (const viewId of [
      ideViewHostBridge.IDE_VIEW_ID_PROBLEMS,
      ideViewHostBridge.IDE_VIEW_ID_OUTPUT,
      ideViewHostBridge.IDE_VIEW_ID_TERMINAL,
      ideViewHostBridge.IDE_VIEW_ID_DEBUG,
    ]) {
      expect(notifySpy).toHaveBeenCalledWith(viewId, false);
    }
  });
});
describe('EditorBottomPanel devtools.bottom.tab', () => {
  it('把插件贡献排列到内置 tab 之后并渲染对应内容', () => {
    pluginSlotRegistry.register({
      slotId: 'devtools.bottom.tab',
      pluginId: 'test:devtools',
      entryId: 'slots',
      meta: { title: 'Slots Inspector' },
      renderer: () => <div data-testid="devtools-tab-body">slot inspector</div>,
    });
    renderPanel();
    const tab = screen.getByRole('tab', { name: 'Slots Inspector' });
    fireEvent.click(tab);
    expect(tab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('devtools-tab-body')).toHaveTextContent('slot inspector');
  });
});