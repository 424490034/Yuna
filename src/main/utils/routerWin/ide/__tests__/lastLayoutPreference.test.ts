import { SHELL_LAYOUT_MODE_PREFERENCE_KEY } from '../../../../../shared/ide/windowLayoutPreference';
import { recordLastLayoutMode } from '../lastLayoutPreference';

jest.mock('../../../nodeServer/server/ideAsync/preferencesStoreCore', () => ({
  writePreferences: jest.fn(),
}));

/** 偏好写入口 */
const preferences = jest.requireMock(
  '../../../nodeServer/server/ideAsync/preferencesStoreCore',
) as { writePreferences: jest.Mock };

describe('上次布局偏好记录', () => {
  beforeEach(() => {
    preferences.writePreferences.mockReset();
  });

  it('记录独立 Editor 窗口为上次布局', () => {
    recordLastLayoutMode('editor');

    expect(preferences.writePreferences).toHaveBeenCalledWith({
      [SHELL_LAYOUT_MODE_PREFERENCE_KEY]: 'editor',
    });
  });

  it('记录独立 Agent 窗口为上次布局', () => {
    recordLastLayoutMode('agent');

    expect(preferences.writePreferences).toHaveBeenCalledWith({
      [SHELL_LAYOUT_MODE_PREFERENCE_KEY]: 'agent',
    });
  });

  it('忽略非布局 surface', () => {
    recordLastLayoutMode('browser');
    recordLastLayoutMode(null);

    expect(preferences.writePreferences).not.toHaveBeenCalled();
  });
});
