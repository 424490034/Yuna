import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type {
  BtStorageJournalFile,
  BtStoragePlan,
  BtStoragePlanFile,
} from '../../types/btStorage';
import {
  assertStorageTarget,
  moveBtStorageFiles,
  resolveStorageDirectory,
  rollbackBtStorageFiles,
  rollbackJournalFiles,
} from '../btStorageFiles';

/** 临时目录列表 */
let tempDirs: string[] = [];

/** 创建临时目录 */
const makeTemp = async (): Promise<string> => {
  const dir = await mkdtemp(join(tmpdir(), 'bt-storage-'));
  tempDirs.push(dir);
  return dir;
};

/** 构建文件计划 */
const makeFile = (
  index: number,
  source: string,
  target: string,
  options: Partial<BtStoragePlanFile> = {},
): BtStoragePlanFile => ({
  index,
  relativePath: join('dir', `f${index}.bin`),
  source,
  target,
  length: 4,
  selected: true,
  padding: false,
  ...options,
});

/** 构建存储计划 */
const makePlan = (params: {
  sourceRoot: string;
  targetRoot: string;
  files: BtStoragePlanFile[];
  mode: BtStoragePlan['mode'];
  multiFile?: boolean;
}): BtStoragePlan => ({
  mode: params.mode,
  sourceDir: dirname(params.sourceRoot),
  targetDir: dirname(params.targetRoot),
  sourceName: 'root',
  targetName: 'root',
  sourceRoot: params.sourceRoot,
  targetRoot: params.targetRoot,
  files: params.files,
  taskOptions: {},
  multiFile: params.multiFile ?? true,
});

afterEach(async () => {
  await Promise.all(tempDirs.map((dir) => rm(dir, { recursive: true, force: true })));
  tempDirs = [];
});

describe('resolveStorageDirectory', () => {
  it('拒绝空目录与不存在的目录', async () => {
    await expect(resolveStorageDirectory(undefined, false)).rejects.toThrow(
      '缺少目标目录',
    );
    const dir = await makeTemp();
    await expect(
      resolveStorageDirectory(join(dir, 'missing'), false),
    ).rejects.toThrow('不存在');
  });

  it('创建目录并返回真实路径', async () => {
    const dir = await makeTemp();
    const target = join(dir, 'nested', 'target');

    const result = await resolveStorageDirectory(target, true);

    expect(result).toBe(target);
    expect((await stat(result)).isDirectory()).toBe(true);
  });
});

describe('assertStorageTarget', () => {
  it('搬移模式拒绝已存在的目标根', async () => {
    const dir = await makeTemp();
    const sourceRoot = join(dir, 'source');
    const targetRoot = join(dir, 'target');
    await mkdir(targetRoot);
    const plan = makePlan({ sourceRoot, targetRoot, files: [], mode: 'move' });

    await expect(
      assertStorageTarget({ plan, allowExisting: true }),
    ).rejects.toThrow('已存在');
  });

  it('定位模式允许目标根已存在', async () => {
    const dir = await makeTemp();
    const sourceRoot = join(dir, 'source');
    const targetRoot = join(dir, 'target');
    await mkdir(targetRoot);
    const plan = makePlan({ sourceRoot, targetRoot, files: [], mode: 'locate' });

    await expect(
      assertStorageTarget({ plan, allowExisting: true }),
    ).resolves.toBeUndefined();
  });

  it('单文件目标控制文件冲突时拒绝', async () => {
    const dir = await makeTemp();
    const sourceRoot = join(dir, 'source.bin');
    const targetRoot = join(dir, 'target.bin');
    await writeFile(sourceRoot, 'source');
    await writeFile(`${targetRoot}.aria2`, 'control');
    const plan = makePlan({
      sourceRoot,
      targetRoot,
      files: [],
      mode: 'move',
      multiFile: false,
    });

    await expect(
      assertStorageTarget({ plan, allowExisting: false }),
    ).rejects.toThrow('控制文件');
  });
});

describe('moveBtStorageFiles', () => {
  it('按目录结构搬移选中文件并跳过未选中与填充文件', async () => {
    const dir = await makeTemp();
    const sourceRoot = join(dir, 'src', 'root');
    const targetRoot = join(dir, 'dst', 'root');
    await mkdir(join(sourceRoot, 'dir'), { recursive: true });
    await writeFile(join(sourceRoot, 'a.bin'), 'aaaa');
    await writeFile(join(sourceRoot, 'dir', 'c.bin'), 'cccc');
    await writeFile(join(sourceRoot, 'skip.bin'), 'skip');
    const files = [
      makeFile(0, join(sourceRoot, 'a.bin'), join(targetRoot, 'a.bin'), {
        relativePath: 'a.bin',
      }),
      makeFile(1, join(sourceRoot, 'skip.bin'), join(targetRoot, 'skip.bin'), {
        selected: false,
      }),
      makeFile(2, join(sourceRoot, 'pad.bin'), join(targetRoot, 'pad.bin'), {
        padding: true,
      }),
      makeFile(3, join(sourceRoot, 'dir', 'c.bin'), join(targetRoot, 'dir', 'c.bin'), {
        relativePath: join('dir', 'c.bin'),
      }),
    ];
    const plan = makePlan({ sourceRoot, targetRoot, files, mode: 'move' });
    const progress: Array<[number, number]> = [];

    await moveBtStorageFiles({
      plan,
      onProgress: (moved, total) => progress.push([moved, total]),
    });

    expect(await readFile(join(targetRoot, 'a.bin'), 'utf8')).toBe('aaaa');
    expect(await readFile(join(targetRoot, 'dir', 'c.bin'), 'utf8')).toBe('cccc');
    await expect(lstat(join(sourceRoot, 'a.bin'))).rejects.toThrow();
    await expect(lstat(join(sourceRoot, 'dir'))).rejects.toThrow();
    expect(await readFile(join(sourceRoot, 'skip.bin'), 'utf8')).toBe('skip');
    expect((await stat(sourceRoot)).isDirectory()).toBe(true);
    expect(progress).toEqual([
      [1, 2],
      [2, 2],
    ]);
  });

  it('目标已存在时拒绝覆盖', async () => {
    const dir = await makeTemp();
    const sourceRoot = join(dir, 'src');
    const targetRoot = join(dir, 'dst');
    const source = join(sourceRoot, 'a.bin');
    const target = join(targetRoot, 'a.bin');
    await mkdir(sourceRoot, { recursive: true });
    await mkdir(targetRoot, { recursive: true });
    await writeFile(source, 'source');
    await writeFile(target, 'existing');
    const plan = makePlan({
      sourceRoot,
      targetRoot,
      files: [makeFile(0, source, target)],
      mode: 'move',
    });

    await expect(moveBtStorageFiles({ plan })).rejects.toThrow('已存在');
    expect(await readFile(source, 'utf8')).toBe('source');
    expect(await readFile(target, 'utf8')).toBe('existing');
  });

  it('选中文件缺失时报错并回滚已搬移文件', async () => {
    const dir = await makeTemp();
    const sourceRoot = join(dir, 'src');
    const targetRoot = join(dir, 'dst');
    await mkdir(sourceRoot, { recursive: true });
    const first = join(sourceRoot, 'a.bin');
    const missing = join(sourceRoot, 'b.bin');
    await writeFile(first, 'aaaa');
    const plan = makePlan({
      sourceRoot,
      targetRoot,
      files: [
        makeFile(0, first, join(targetRoot, 'a.bin')),
        makeFile(1, missing, join(targetRoot, 'b.bin')),
      ],
      mode: 'move',
    });

    await expect(moveBtStorageFiles({ plan })).rejects.toThrow('未找到');
    expect(await readFile(first, 'utf8')).toBe('aaaa');
    await expect(lstat(join(targetRoot, 'a.bin'))).rejects.toThrow();
  });

  it('取消后回滚本次已搬移文件', async () => {
    const dir = await makeTemp();
    const sourceRoot = join(dir, 'src');
    const targetRoot = join(dir, 'dst');
    await mkdir(sourceRoot, { recursive: true });
    const first = join(sourceRoot, 'a.bin');
    const second = join(sourceRoot, 'b.bin');
    await writeFile(first, 'aaaa');
    await writeFile(second, 'bbbb');
    const controller = new AbortController();
    const plan = makePlan({
      sourceRoot,
      targetRoot,
      files: [
        makeFile(0, first, join(targetRoot, 'a.bin')),
        makeFile(1, second, join(targetRoot, 'b.bin')),
      ],
      mode: 'move',
    });

    await expect(
      moveBtStorageFiles({
        plan,
        signal: controller.signal,
        onProgress: (moved) => {
          if (moved === 1) {
            controller.abort();
          }
        },
      }),
    ).rejects.toThrow();

    expect(await readFile(first, 'utf8')).toBe('aaaa');
    expect(await readFile(second, 'utf8')).toBe('bbbb');
    await expect(lstat(join(targetRoot, 'a.bin'))).rejects.toThrow();
  });
});

describe('rollbackJournalFiles', () => {
  it('按 journal 状态恢复源文件且不覆盖已有源', async () => {
    const dir = await makeTemp();
    const movedTarget = join(dir, 'moved', 'a.bin');
    const movedSource = join(dir, 'source', 'a.bin');
    const bothSource = join(dir, 'both', 'source.bin');
    const bothTarget = join(dir, 'both', 'target.bin');
    const untouchedTarget = join(dir, 'untouched', 'a.bin');
    const skippedTarget = join(dir, 'skipped', 'a.bin');
    const paddingTarget = join(dir, 'padding', 'a.bin');
    await mkdir(dirname(movedTarget), { recursive: true });
    await mkdir(dirname(bothSource), { recursive: true });
    await mkdir(dirname(untouchedTarget), { recursive: true });
    await mkdir(dirname(skippedTarget), { recursive: true });
    await mkdir(dirname(paddingTarget), { recursive: true });
    await writeFile(movedTarget, 'moved');
    await writeFile(bothSource, 'source');
    await writeFile(bothTarget, 'target');
    await writeFile(untouchedTarget, 'untouched');
    await writeFile(skippedTarget, 'skipped');
    await writeFile(paddingTarget, 'padding');
    const makeJournal = (
      source: string,
      target: string,
      options: Partial<BtStorageJournalFile> = {},
    ): BtStorageJournalFile => ({
      relativePath: 'a.bin',
      source,
      target,
      selected: true,
      padding: false,
      ...options,
    });
    const files = [
      makeJournal(movedSource, movedTarget),
      makeJournal(bothSource, bothTarget),
      makeJournal(join(dir, 'missing', 'a.bin'), join(dir, 'missing', 'b.bin')),
      makeJournal(join(dir, 'skip', 'a.bin'), skippedTarget, { selected: false }),
      makeJournal(join(dir, 'pad', 'a.bin'), paddingTarget, { padding: true }),
      makeJournal(join(dir, 'restored', 'a.bin'), untouchedTarget),
    ];

    await rollbackJournalFiles(files);

    expect(await readFile(movedSource, 'utf8')).toBe('moved');
    await expect(lstat(movedTarget)).rejects.toThrow();
    expect(await readFile(bothSource, 'utf8')).toBe('source');
    await expect(lstat(bothTarget)).rejects.toThrow();
    await expect(lstat(skippedTarget)).resolves.toBeDefined();
    await expect(lstat(paddingTarget)).resolves.toBeDefined();
    expect(await readFile(join(dir, 'restored', 'a.bin'), 'utf8')).toBe(
      'untouched',
    );
    await expect(lstat(untouchedTarget)).rejects.toThrow();
  });

  it('回滚存储计划中的选中文件', async () => {
    const dir = await makeTemp();
    const sourceRoot = join(dir, 'src');
    const targetRoot = join(dir, 'dst');
    const source = join(sourceRoot, 'a.bin');
    const target = join(targetRoot, 'a.bin');
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, 'moved');
    const plan = makePlan({
      sourceRoot,
      targetRoot,
      files: [makeFile(0, source, target)],
      mode: 'move',
    });

    await rollbackBtStorageFiles(plan);

    expect(await readFile(source, 'utf8')).toBe('moved');
    await expect(lstat(target)).rejects.toThrow();
  });
});
