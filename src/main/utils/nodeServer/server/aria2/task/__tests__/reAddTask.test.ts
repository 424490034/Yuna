import { existsSync } from 'node:fs';
import { Aria2Application } from '../../../../../aria2/Aria2Application';
import { findBtOutputConflict } from '../../../../../aria2/task/btOutputConflict';
import { applyReAddOverrides, reAddTaskCore } from '../reAddTask';

/** 可配置的种子缓存查询 */
const mockTorrentFind = jest.fn();

jest.mock('node:fs', () => ({
  existsSync: jest.fn(),
}));

jest.mock('../../../../../aria2/Aria2Application', () => ({
  Aria2Application: {
    engineClient: {
      fetchTaskItem: jest.fn(),
      getOption: jest.fn(),
      getTaskUris: jest.fn(),
      addUri: jest.fn(),
      addTorrent: jest.fn(),
      removeTask: jest.fn(),
      removeTaskResult: jest.fn(),
      forceRemoveTask: jest.fn(),
    },
  },
}));

jest.mock('../../../../../aria2/storage/Aria2TorrentStore', () => ({
  getAria2TorrentStore: () => ({ find: mockTorrentFind }),
}));

jest.mock('../../../../../aria2/storage/Aria2HistoryStore', () => ({
  getAria2HistoryStore: () => ({ queryTaskUris: () => [] }),
}));

jest.mock('../../../../../aria2/task/btOutputConflict', () => ({
  findBtOutputConflict: jest.fn(),
}));

/** 读取引擎客户端 mock */
const getClient = () =>
  Aria2Application.engineClient as NonNullable<
    typeof Aria2Application.engineClient
  >;

describe('reAddTaskCore', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockTorrentFind.mockReturnValue(null);
    (getClient().fetchTaskItem as jest.Mock).mockResolvedValue({
      status: 'complete',
      dir: '/downloads',
      files: [{ path: '/downloads/demo.bin' }],
    });
    (getClient().getOption as jest.Mock).mockResolvedValue({
      dir: '/downloads',
      split: '4',
    });
    (getClient().getTaskUris as jest.Mock).mockResolvedValue([
      [{ uri: 'https://example.com/demo.bin' }],
    ]);
    (getClient().addUri as jest.Mock).mockResolvedValue(['new-gid']);
    (getClient().addTorrent as jest.Mock).mockResolvedValue('bt-gid');
    (getClient().removeTaskResult as jest.Mock).mockResolvedValue('OK');
    (existsSync as jest.Mock).mockReturnValue(true);
    (findBtOutputConflict as jest.Mock).mockResolvedValue(null);
  });

  it('重新下载目标已存在时自动改名而非报错', async () => {
    (findBtOutputConflict as jest.Mock).mockImplementation(
      async (_dir: string, name: string) =>
        name === 'demo.bin'
          ? { reason: 'existing-files', existingPath: '/downloads/demo.bin' }
          : null,
    );

    const result = await reAddTaskCore({ gid: 'gid-1', mode: 'redownload' });

    expect(result).toEqual({ gid: 'new-gid', source: 'uri' });
    expect(getClient().addUri).toHaveBeenCalledWith({
      uris: ['https://example.com/demo.bin'],
      options: expect.objectContaining({ out: 'demo (1).bin' }),
    });
    expect(getClient().addUri).toHaveBeenCalledWith({
      uris: ['https://example.com/demo.bin'],
      options: expect.not.objectContaining({ 'allow-overwrite': 'true' }),
    });
  });

  it('显式确认覆盖后允许重新下载', async () => {
    const result = await reAddTaskCore({
      gid: 'gid-1',
      mode: 'redownload',
      overwrite: true,
    });

    expect(result).toEqual({ gid: 'new-gid', source: 'uri' });
    expect(getClient().addUri).toHaveBeenCalledWith({
      uris: ['https://example.com/demo.bin'],
      options: expect.objectContaining({ 'allow-overwrite': 'true' }),
    });
  });

  it('目标文件不存在时直接重新下载且不启用覆盖', async () => {
    (existsSync as jest.Mock).mockReturnValue(false);

    await reAddTaskCore({ gid: 'gid-1', mode: 'redownload' });

    expect(getClient().addUri).toHaveBeenCalledWith({
      uris: ['https://example.com/demo.bin'],
      options: expect.not.objectContaining({ 'allow-overwrite': 'true' }),
    });
  });

  it('重试存在 .aria2 断点时保留原名续传，不改名', async () => {
    (getClient().fetchTaskItem as jest.Mock).mockResolvedValue({
      status: 'error',
      dir: '/downloads',
      files: [{ path: '/downloads/demo.bin' }],
    });
    // info 半成品控制文件存在：existsSync 对所有路径返回 true
    const result = await reAddTaskCore({ gid: 'gid-1', mode: 'retry' });

    expect(result).toEqual({ gid: 'new-gid', source: 'uri' });
    expect(getClient().addUri).toHaveBeenCalledWith({
      uris: ['https://example.com/demo.bin'],
      options: expect.not.objectContaining({ out: 'demo (1).bin' }),
    });
  });

  it('重试时替换 URI 并应用选项覆盖', async () => {
    (getClient().fetchTaskItem as jest.Mock).mockResolvedValue({
      status: 'error',
      dir: '/downloads',
      files: [{ path: '/downloads/demo.bin' }],
    });

    const result = await reAddTaskCore({
      gid: 'gid-1',
      mode: 'retry',
      overrides: {
        uris: ['https://cdn.example.com/new.bin'],
        dir: '/new-dir',
        out: 'renamed.bin',
        split: 8,
        cookie: 'sid=1',
      },
    });

    expect(result).toEqual({ gid: 'new-gid', source: 'uri' });
    expect(getClient().addUri).toHaveBeenCalledWith({
      uris: ['https://cdn.example.com/new.bin'],
      options: expect.objectContaining({
        dir: '/new-dir',
        out: 'renamed.bin',
        split: '8',
        header: 'Cookie: sid=1',
      }),
    });
  });

  it('BT 任务继续使用种子缓存并忽略 URI 覆盖', async () => {
    (getClient().fetchTaskItem as jest.Mock).mockResolvedValue({
      status: 'error',
      dir: '/downloads',
      infoHash: 'a'.repeat(40),
      files: [{ path: '/downloads/movie.mkv' }],
    });
    mockTorrentFind.mockReturnValue(Buffer.from('torrent-data'));

    const result = await reAddTaskCore({
      gid: 'gid-1',
      mode: 'retry',
      overrides: { uris: ['https://cdn.example.com/other.bin'] },
    });

    expect(result).toEqual({ gid: 'bt-gid', source: 'torrent' });
    expect(getClient().getTaskUris).not.toHaveBeenCalled();
    expect(getClient().addUri).not.toHaveBeenCalled();
    expect(getClient().addTorrent).toHaveBeenCalledWith(
      expect.objectContaining({ torrent: Buffer.from('torrent-data').toString('base64') }),
    );
  });
});

describe('applyReAddOverrides', () => {
  it('覆盖文本选项并以空字符串清除原值', () => {
    const result = applyReAddOverrides({
      options: {
        dir: '/old',
        out: 'old.bin',
        split: '4',
        'user-agent': 'old-ua',
        referer: 'https://old.example.com',
        'all-proxy': 'http://old-proxy',
      },
      uris: ['https://old.example.com/old.bin'],
      isBt: false,
      overrides: {
        dir: '/new',
        out: '',
        split: 8,
        userAgent: '',
        referer: 'https://new.example.com',
        allProxy: '',
      },
    });

    expect(result.options).toEqual({
      dir: '/new',
      split: '8',
      referer: 'https://new.example.com',
    });
  });

  it('未传字段时保留原有选项与 URI', () => {
    const result = applyReAddOverrides({
      options: { dir: '/old', header: 'X-Token: old' },
      uris: ['https://old.example.com/old.bin'],
      isBt: false,
      overrides: {},
    });

    expect(result.options).toEqual({
      dir: '/old',
      header: 'X-Token: old',
    });
    expect(result.uris).toEqual(['https://old.example.com/old.bin']);
  });

  it('合并请求头并覆盖同名核心头', () => {
    const result = applyReAddOverrides({
      options: {
        header: 'Cookie: a=1\nAuthorization: Bearer old\nX-Token: old',
      },
      uris: [],
      isBt: false,
      overrides: {
        cookie: 'a=2',
        authorization: '',
        headers: ['X-Token: new', 'X-Empty:'],
      },
    });

    expect(result.options.header).toBe('X-Token: new\nCookie: a=2');
  });

  it('覆盖 UA 与 Referer 时移除同名请求头', () => {
    const result = applyReAddOverrides({
      options: {
        header: 'User-Agent: old-agent\nReferer: https://old.example.com\nX-Token: keep',
      },
      uris: [],
      isBt: false,
      overrides: { userAgent: 'new-agent', referer: '' },
    });

    expect(result.options).toEqual({
      header: 'X-Token: keep',
      'user-agent': 'new-agent',
    });
  });

  it('替换非 BT 任务 URI 并过滤空值', () => {
    const result = applyReAddOverrides({
      options: {},
      uris: ['https://old.example.com/old.bin'],
      isBt: false,
      overrides: { uris: ['  https://new.example.com/new.bin  ', ''] },
    });

    expect(result.uris).toEqual(['https://new.example.com/new.bin']);
  });

  it('空 URI 列表不覆盖原链接', () => {
    const result = applyReAddOverrides({
      options: {},
      uris: ['https://old.example.com/old.bin'],
      isBt: false,
      overrides: { uris: ['', '  '] },
    });

    expect(result.uris).toEqual(['https://old.example.com/old.bin']);
  });

  it('BT 任务忽略 URI 覆盖', () => {
    const result = applyReAddOverrides({
      options: {},
      uris: ['magnet:?xt=urn:btih:abc'],
      isBt: true,
      overrides: { uris: ['https://new.example.com/new.bin'] },
    });

    expect(result.uris).toEqual(['magnet:?xt=urn:btih:abc']);
  });
});
