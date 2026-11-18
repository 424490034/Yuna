import { Aria2Application } from '../../../../../aria2/Aria2Application';
import loadDirectoryPreferences from '../loadDirectoryPreferences';
import saveDirectoryPreferences from '../saveDirectoryPreferences';
import type { SaveDirectoryPreferencesRequest } from '../saveDirectoryPreferences';

jest.mock('../../../../../logger', () => ({
  aria2Logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

jest.mock('../../../../../aria2/Aria2Application', () => ({
  Aria2Application: {
    configManager: {
      getUserConfigWithDefaults: jest.fn(),
      setUserConfig: jest.fn(),
    },
  },
}));

/** 配置管理器 mock */
const manager = Aria2Application.configManager as unknown as {
  /** 读取用户配置 */
  getUserConfigWithDefaults: jest.Mock;
  /** 写入用户配置 */
  setUserConfig: jest.Mock;
};

/**
 * 构造读取请求参数
 * @returns 请求参数
 */
const buildLoadProps = () =>
  ({ requestBody: { body: {} } }) as unknown as Parameters<
    typeof loadDirectoryPreferences
  >[0];

/**
 * 构造保存请求参数
 * @param body 请求体
 * @returns 请求参数
 */
const buildSaveProps = (body: SaveDirectoryPreferencesRequest) =>
  ({ requestBody: { body } }) as unknown as Parameters<
    typeof saveDirectoryPreferences
  >[0];

beforeEach(() => {
  jest.clearAllMocks();
  manager.getUserConfigWithDefaults.mockReturnValue({
    'favorite-directories': [' D:/media ', 'd:\\Media\\', '', 7],
    'history-directories': ['D:/a', 'D:/a', 'D:/b'],
  });
});

describe('loadDirectoryPreferences', () => {
  it('归一化收藏与历史目录', async () => {
    const result = await loadDirectoryPreferences(buildLoadProps());
    expect(result).toEqual({
      favorites: ['D:/media'],
      history: ['D:/a', 'D:/b'],
    });
    expect(manager.getUserConfigWithDefaults).toHaveBeenCalledTimes(1);
  });
});

describe('saveDirectoryPreferences', () => {
  it('仅保存传入的收藏字段并归一化', async () => {
    const result = await saveDirectoryPreferences(
      buildSaveProps({ favorites: [' D:/x ', 'd:\\x\\', 'D:/y'] }),
    );
    expect(result).toEqual({
      favorites: ['D:/x', 'D:/y'],
      history: ['D:/a', 'D:/b'],
    });
    expect(manager.setUserConfig).toHaveBeenCalledTimes(1);
    expect(manager.setUserConfig).toHaveBeenCalledWith('favorite-directories', [
      'D:/x',
      'D:/y',
    ]);
  });

  it('仅保存传入的历史字段并限制数量', async () => {
    const history = Array.from({ length: 12 }, (_, index) => `D:/h-${index}`);
    const result = await saveDirectoryPreferences(
      buildSaveProps({ history }),
    );
    expect(result.history).toHaveLength(10);
    expect(result.favorites).toEqual(['D:/media']);
    expect(manager.setUserConfig).toHaveBeenCalledWith(
      'history-directories',
      history.slice(0, 10),
    );
  });

  it('同时保存收藏与历史字段', async () => {
    const result = await saveDirectoryPreferences(
      buildSaveProps({ favorites: ['D:/f'], history: [] }),
    );
    expect(result).toEqual({ favorites: ['D:/f'], history: [] });
    expect(manager.setUserConfig).toHaveBeenCalledTimes(2);
  });

  it('非法列表字段拒绝写入', async () => {
    await expect(
      saveDirectoryPreferences(
        buildSaveProps({
          favorites: 'D:/x' as unknown as string[],
        }),
      ),
    ).rejects.toThrow('favorites 必须为字符串数组');
    expect(manager.setUserConfig).not.toHaveBeenCalled();
  });
});
