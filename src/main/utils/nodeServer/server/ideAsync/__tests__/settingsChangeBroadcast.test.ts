/**
 * @jest-environment node
 */
// info 设置变更单广播单测：一次调用只发一条消息，单域给精确 path、多域给空 path 兼容保守刷新

jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  broadcastYunaSettingsChanged: jest.fn(),
  broadcastToYunaWindows: jest.fn(),
  YUNA_SHELL_SETTINGS_CHANGED_CHANNEL: 'yuna-shell:settingsChanged',
}));

import {
  broadcastToYunaWindows,
  YUNA_SHELL_SETTINGS_CHANGED_CHANNEL,
} from '../../../../routerWin/ide/yunaAppWindow';
import { broadcastSettingsDomainsChanged } from '../settingsChangeBroadcast';

// info 窗口投递桩
const sendMock = jest.mocked(broadcastToYunaWindows);

beforeEach(() => {
  sendMock.mockClear();
});

describe('broadcastSettingsDomainsChanged', () => {
  it('单域变更只发一条并给出精确 path', () => {
    broadcastSettingsDomainsChanged(['models']);
    expect(sendMock).toHaveBeenCalledTimes(1);
    expect(sendMock).toHaveBeenCalledWith(YUNA_SHELL_SETTINGS_CHANGED_CHANNEL, {
      path: 'models',
      domains: ['models'],
    });
  });

  it('多域变更只发一条，path 置空兼容既有保守刷新', () => {
    broadcastSettingsDomainsChanged(['agent', 'language']);
    expect(sendMock).toHaveBeenCalledTimes(1);
    expect(sendMock).toHaveBeenCalledWith(YUNA_SHELL_SETTINGS_CHANGED_CHANNEL, {
      path: '',
      domains: ['agent', 'language'],
    });
  });

  it('空域集合不广播', () => {
    broadcastSettingsDomainsChanged([]);
    expect(sendMock).not.toHaveBeenCalled();
  });
});
