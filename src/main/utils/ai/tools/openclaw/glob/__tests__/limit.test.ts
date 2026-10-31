import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

// info globby@16 为纯 ESM，jest(CJS) 无法直接解析：仅桩出返回列表
// info （被测点为候选上限/limit 截断/并发 stat 段，不依赖真实 glob 匹配）
jest.mock('globby', () => ({ globby: jest.fn() }));

import { globby } from 'globby';

import { globCandidateCap, openclawGlobTool } from '../tool';

const globbyMock = globby as jest.MockedFunction<typeof globby>;

/** 临时目录（测试结束统一清理） */
let tmpRoot = '';

describe('openclawGlob 结果限制与候选上限', () => {
  beforeEach(async () => {
    globbyMock.mockReset();
    tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'glob-limit-'));
  });

  afterEach(async () => {
    if (tmpRoot) {
      await fs.rm(tmpRoot, { recursive: true, force: true });
      tmpRoot = '';
    }
  });

  it('候选硬上限至少 2000 且随 limit 线性放大', () => {
    expect(globCandidateCap(10)).toBe(2000);
    expect(globCandidateCap(500)).toBe(5000);
    expect(globCandidateCap(1000)).toBe(10000);
  });

  it('limit 截断返回且 total/truncated 按全量匹配数计算', async () => {
    const paths: string[] = [];
    for (let i = 0; i < 5; i += 1) {
      const filePath = path.join(tmpRoot, `file-${i}.txt`);
      await fs.writeFile(filePath, `content ${i}\n`, 'utf-8');
      paths.push(filePath);
    }
    globbyMock.mockResolvedValue(paths);

    const result = await openclawGlobTool.execute({
      pattern: '**/*.txt',
      cwd: tmpRoot,
      limit: 2,
    });

    const shaped = result as {
      success: boolean;
      total?: number;
      returned?: number;
      truncated?: boolean;
      results?: unknown[];
    };
    expect(shaped.success).toBe(true);
    expect(shaped.total).toBe(5);
    expect(shaped.returned).toBe(2);
    expect(shaped.truncated).toBe(true);
    expect(shaped.results).toHaveLength(2);

    // 断言 globby 收到 gitignore 选项（接 gitignore 级联过滤）
    expect(globbyMock).toHaveBeenCalledWith(
      '**/*.txt',
      expect.objectContaining({ gitignore: true }),
    );
  }, 10000);
});
