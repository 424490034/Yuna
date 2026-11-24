/**
 * @jest-environment node
 */
// info 设置变更广播单测：一次调用只发一条消息，携带域集合/目标窗口/版本/补丁

jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  broadcastYunaSettingsChanged: jest.fn(),
  broadcastToYunaWindows: jest.fn(),
  listYunaWindowIds: jest.fn(() => ['w1', 'w2']),
  YUNA_SHELL_SETTINGS_CHANGED_CHANNEL: 'yuna-shell:settingsChanged',
}));

jest.mock('../workspaceWindowRoots', () => ({
  readIdeIdentityForWindow: jest.fn((winId: string) => `identity:${winId}`),
}));

import {
  broadcastToYunaWindows,
  listYunaWindowIds,
  YUNA_SHELL_SETTINGS_CHANGED_CHANNEL,
} from '../../../../routerWin/ide/yunaAppWindow';
import { readIdeIdentityForWindow } from '../workspaceWindowRoots';
import { broadcastSettingsDomainsChanged } from '../settingsChangeBroadcast';

// info 广播投递桩
const sendMock = jest.mocked(broadcastToYunaWindows);
// info 存活窗口列表桩
const listMock = jest.mocked(listYunaWindowIds);
// info 窗口身份解析桩
const identityMock = jest.mocked(readIdeIdentityForWindow);

beforeEach(() => {
  sendMock.mockClear();
  listMock.mockReturnValue(['w1', 'w2']);
  identityMock.mockImplementation((winId?: string) => `identity:${winId ?? ''}`);
});

describe('broadcastSettingsDomainsChanged', () => {
  it('单域仍填充 path 并携带全量目标窗口', () => {
    broadcastSettingsDomainsChanged(['models']);
    expect(sendMock).toHaveBeenCalledTimes(1);
    expect(sendMock).toHaveBeenCalledWith(
      YUNA_SHELL_SETTINGS_CHANGED_CHANNEL,
      {
        path: 'models',
        domains: ['models'],
        winIds: ['w1', 'w2'],
      },
      { winIds: new Set(['w1', 'w2']) },
    );
  });

  it('多域 path 置空，载荷携带版本与补丁', () => {
    broadcastSettingsDomainsChanged(['agent', 'language'], {
      version: 7,
      versions: { agent: 3, language: 4 },
      patch: { agent: { referencesEditable: false }, language: 'en' },
      originWinId: 'w1',
      scope: 'global',
    });
    expect(sendMock).toHaveBeenCalledTimes(1);
    expect(sendMock).toHaveBeenCalledWith(
      YUNA_SHELL_SETTINGS_CHANGED_CHANNEL,
      {
        path: '',
        domains: ['agent', 'language'],
        winIds: ['w1', 'w2'],
        version: 7,
        versions: { agent: 3, language: 4 },
        patch: { agent: { referencesEditable: false }, language: 'en' },
        originWinId: 'w1',
        scope: 'global',
      },
      { winIds: new Set(['w1', 'w2']) },
    );
  });

  it('工作区作用域仅投递同身份窗口与发起窗口', () => {
    listMock.mockReturnValue(['w1', 'w2', 'w3']);
    identityMock.mockImplementation((winId?: string) =>
      winId === 'w3' ? 'identity:other' : 'identity:shared',
    );
    broadcastSettingsDomainsChanged(['agent'], {
      scope: 'workspace',
      identity: 'identity:shared',
      originWinId: 'w1',
      patch: { agent: {} },
      version: 2,
    });
    expect(sendMock).toHaveBeenCalledTimes(1);
    const payload = sendMock.mock.calls[0][1] as { winIds: string[] };
    expect(payload.winIds).toEqual(['w1', 'w2']);
    expect(sendMock.mock.calls[0][2]).toEqual({ winIds: new Set(['w1', 'w2']) });
  });

  it('空域集合不广播', () => {
    broadcastSettingsDomainsChanged([]);
    expect(sendMock).not.toHaveBeenCalled();
  });
});
