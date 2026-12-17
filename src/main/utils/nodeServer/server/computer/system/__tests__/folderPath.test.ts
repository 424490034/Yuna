/**
 * @jest-environment node
 */
// 系统目录接口保留资产回归：返回 getSystemPaths 的系统目录清单。
const mockGetSystemPaths = jest.fn();

jest.mock('../../../../../systemFolder', () => ({
  getSystemPaths: () => mockGetSystemPaths(),
}));

import folderPathHandler from '../folderPath';

describe('系统目录列表接口', () => {
  beforeEach(() => {
    mockGetSystemPaths.mockReset();
  });

  it('返回系统目录选项清单', async () => {
    const options = [
      { label: '桌面', value: 'desktop', path: 'C:/Users/demo/Desktop' },
      { label: '下载', value: 'downloads', path: 'C:/Users/demo/Downloads' },
    ];
    mockGetSystemPaths.mockReturnValue(options);
    await expect(folderPathHandler()).resolves.toEqual(options);
    expect(mockGetSystemPaths).toHaveBeenCalledTimes(1);
  });
});
