import { addParsedBtTask } from '../torrentTaskAdd';
import { findBtOutputConflict } from '../btOutputConflict';

jest.mock('../btDuplicatePolicy', () => ({
  acquireBtInfoHashAdmission: jest.fn(async () => () => undefined),
  inspectBtDuplicate: jest.fn(() => ({ action: 'create' })),
  TorrentDuplicateConflictError: class TorrentDuplicateConflictError extends Error {},
  existingFilesConflict: jest.fn(),
}));

jest.mock('../btOutputConflict', () => ({
  assertNoBtStorageOperationOverlap: jest.fn().mockResolvedValue(undefined),
  findBtOutputConflict: jest.fn().mockResolvedValue(null),
}));

jest.mock('../btOutputReservation', () => ({
  withBtOutputAdmission: (
    _dirs: unknown,
    run: () => Promise<unknown>,
  ) => run(),
  reserveBtOutput: jest.fn(() => 'reservation-1'),
  attachBtOutputGid: jest.fn(),
  releaseBtOutputReservation: jest.fn(),
}));

jest.mock('../magnetMetadataRuntime', () => ({
  emitBtDuplicateConflict: jest.fn(),
  loadBtDuplicateCandidates: jest.fn(async () => []),
}));

/** 构造已解析种子输入 */
const makeInput = (overrides?: Record<string, unknown>) => ({
  torrentBase64: 'dG9ycmVudA==',
  infoHash: 'hash-1',
  name: 'movie.mkv',
  multiFile: false,
  files: [{ index: 1, path: 'movie.mkv', length: 100 }],
  selectedFiles: [1],
  saveDir: 'D:/downloads',
  duplicatePolicy: 'reuse' as const,
  options: {},
  ...overrides,
});

describe('addParsedBtTask 同名自动改名', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('单文件冲突时 index-out 改名为 (1)', async () => {
    (findBtOutputConflict as jest.Mock).mockImplementation(
      async (_dir: string, name: string) =>
        name === 'movie.mkv'
          ? { reason: 'existing-files', existingPath: 'D:/downloads/movie.mkv' }
          : null,
    );
    const engine = { addTorrent: jest.fn(async () => 'g1') };

    const gid = await addParsedBtTask(engine, makeInput());

    expect(gid).toBe('g1');
    expect(engine.addTorrent).toHaveBeenCalledWith(
      expect.objectContaining({
        options: expect.objectContaining({
          dir: 'D:/downloads',
          'index-out': ['1=movie (1).mkv'],
        }),
      }),
    );
  });

  test('多文件冲突时替换根目录名并保留相对路径', async () => {
    (findBtOutputConflict as jest.Mock).mockImplementation(
      async (_dir: string, name: string) =>
        name === 'pack'
          ? { reason: 'existing-files', existingPath: 'D:/downloads/pack' }
          : null,
    );
    const engine = { addTorrent: jest.fn(async () => 'g2') };

    await addParsedBtTask(
      engine,
      makeInput({
        name: 'pack',
        multiFile: true,
        files: [
          { index: 1, path: 'sub/a.bin', length: 1 },
          { index: 2, path: 'b.bin', length: 1 },
        ],
        selectedFiles: [1, 2],
      }),
    );

    expect(engine.addTorrent).toHaveBeenCalledWith(
      expect.objectContaining({
        options: expect.objectContaining({
          dir: 'D:/downloads',
          'index-out': ['1=pack (1)/sub/a.bin', '2=pack (1)/b.bin'],
        }),
      }),
    );
  });

  test('无冲突时不写 index-out', async () => {
    const engine = {
      addTorrent: jest.fn(
        async (_params: { options?: Record<string, unknown> }) => 'g3',
      ),
    };

    await addParsedBtTask(engine, makeInput());

    const options = engine.addTorrent.mock.calls[0]?.[0]?.options;
    expect(options?.['index-out']).toBeUndefined();
  });
});
