/**
 * 程序目录初始化测试：子目录存在性检查必须并发，缺失的目录才创建。
 */
const mockIsExistFolder = jest.fn();
const mockMkdirFolder = jest.fn();

jest.mock('../node/utils', () => ({
  isExistFolder: (...args: unknown[]) => mockIsExistFolder(...args),
  mkdirFolder: (...args: unknown[]) => mockMkdirFolder(...args),
}));

jest.mock('../../config/folderAssets', () => ({
  PROGRAM_PATH: '/program',
  PROGRAM_DATA_CHILD_FOLDER_LIST: ['/program/a', '/program/b', '/program/c'],
}));

import { createChildFolder, createProgramFolder } from '../programData';

describe('programData 目录初始化', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('并发发起全部子目录存在性检查', async () => {
    const resolvers: Array<(value: boolean) => void> = [];
    mockIsExistFolder.mockImplementation(
      () => new Promise<boolean>((resolve) => resolvers.push(resolve)),
    );

    const task = createChildFolder();
    expect(mockIsExistFolder).toHaveBeenCalledTimes(3);
    expect(mockMkdirFolder).not.toHaveBeenCalled();
    resolvers.forEach((resolve) => resolve(true));
    await task;
    expect(mockMkdirFolder).not.toHaveBeenCalled();
  });

  it('仅对不存在的子目录调用 mkdirFolder', async () => {
    mockIsExistFolder
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(false);

    await createChildFolder();
    expect(mockMkdirFolder).toHaveBeenCalledTimes(2);
    expect(mockMkdirFolder).toHaveBeenCalledWith('/program/b');
    expect(mockMkdirFolder).toHaveBeenCalledWith('/program/c');
  });

  it('先确保根目录存在，再初始化子目录', async () => {
    mockIsExistFolder.mockResolvedValue(false);

    await createProgramFolder();
    expect(mockIsExistFolder).toHaveBeenCalledWith('/program');
    expect(mockIsExistFolder).toHaveBeenCalledWith('/program/a');
    expect(mockMkdirFolder).toHaveBeenCalledWith('/program');
    expect(mockMkdirFolder).toHaveBeenCalledWith('/program/a');
  });
});
