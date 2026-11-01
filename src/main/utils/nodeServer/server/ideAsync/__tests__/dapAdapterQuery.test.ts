/**
 * 调试适配器清单路由单测：扩展字段 / 结构化安装元数据 / cwd 推荐推断
 *
 * @jest-environment node
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { handleDapAdapters } from '../dapAdapterQuery';
import type { DapAdapterItem, DapAdaptersResp } from '../dapAdapterQuery';

/** handler 入参类型（测试构造用） */
type AdaptersProps = Parameters<typeof handleDapAdapters>[0];

/**
 * 构造 handler 入参（仅 requestBody.body 被消费）。
 * @param body 请求体
 * @returns 入参
 */
function buildProps(body: Record<string, unknown> = {}): AdaptersProps {
  return { requestBody: { body } } as unknown as AdaptersProps;
}

/**
 * 按标识查找条目。
 * @param resp 响应
 * @param id 适配器标识
 * @returns 条目；不存在返回 undefined
 */
function findItem(resp: DapAdaptersResp, id: string): DapAdapterItem | undefined {
  return resp.adapters.find((item) => item.id === id);
}

describe('dapAdapterQuery 适配器清单路由', () => {
  /** 临时工作目录根 */
  let tempRoot = '';

  beforeAll(() => {
    tempRoot = mkdtempSync(path.join(os.tmpdir(), 'dap-adapters-'));
  });

  afterAll(() => {
    rmSync(tempRoot, { recursive: true, force: true });
  });

  /**
   * 创建临时目录并写入标记文件。
   * @param name 目录名
   * @param files 顶层文件名
   * @returns 绝对目录路径
   */
  function makeDir(name: string, files: string[] = []): string {
    const dir = path.join(tempRoot, name);
    mkdirSync(dir, { recursive: true });
    for (const file of files) {
      writeFileSync(path.join(dir, file), '');
    }
    return dir;
  }

  it('清单：14 个内置适配器均带语言与扩展名', async () => {
    const resp = await handleDapAdapters(buildProps());
    expect(resp.ok).toBe(true);
    expect(resp.adapters).toHaveLength(14);
    expect(resp.availableIds).toEqual(
      resp.adapters.filter((item) => item.available).map((item) => item.id),
    );
    for (const item of resp.adapters) {
      expect(item.languages.length).toBeGreaterThan(0);
      expect(item.fileTypes.length).toBeGreaterThan(0);
      expect(item.installHint.length).toBeGreaterThan(0);
    }
  });

  it('扩展字段：语言、连接模式与目录启动能力', async () => {
    const resp = await handleDapAdapters(buildProps());
    expect(findItem(resp, 'debugpy')).toMatchObject({
      languages: ['python'],
      fileTypes: ['.py'],
    });
    expect(findItem(resp, 'dlv')).toMatchObject({
      languages: ['go'],
      acceptsDirectoryProgram: true,
      transport: 'reverse',
    });
    expect(findItem(resp, 'codelldb')).toMatchObject({ transport: 'socket' });
    expect(findItem(resp, 'lldb-dap')?.languages).toEqual(['c', 'cpp', 'rust', 'swift', 'zig']);
  });

  it('安装元数据：包管理器 / 下载 / 工具链三类结构化', async () => {
    const resp = await handleDapAdapters(buildProps());
    expect(findItem(resp, 'debugpy')?.install).toEqual({
      kind: 'package',
      command: 'pip install debugpy',
    });
    expect(findItem(resp, 'rdbg')?.install).toEqual({
      kind: 'package',
      command: 'gem install debug',
    });
    expect(findItem(resp, 'codelldb')?.install).toMatchObject({
      kind: 'download',
      url: expect.stringMatching(/^https:\/\//),
    });
    expect(findItem(resp, 'dart-debug-adapter')?.install).toMatchObject({
      kind: 'toolchain',
      url: expect.stringMatching(/^https:\/\//),
    });
  });

  it('cwd 非法：相对路径与不存在的路径均忽略推荐', async () => {
    const relative = await handleDapAdapters(buildProps({ cwd: 'some/relative/path' }));
    expect(relative.recommendedId).toBeUndefined();
    const missing = await handleDapAdapters(
      buildProps({ cwd: path.join(tempRoot, 'not-exists-dir') }),
    );
    expect(missing.recommendedId).toBeUndefined();
  });

  it('cwd 合法：按根标记推荐 Node 适配器', async () => {
    const dir = makeDir('node-app', ['package.json', 'tsconfig.json']);
    const resp = await handleDapAdapters(buildProps({ cwd: dir }));
    expect(resp.recommendedId).toBe('js-debug-adapter');
  });

  it('cwd 合法：按根标记推荐 Go 适配器', async () => {
    const dir = makeDir('go-app', ['go.mod']);
    const resp = await handleDapAdapters(buildProps({ cwd: dir }));
    expect(resp.recommendedId).toBe('dlv');
  });

  it('cwd 合法：通配根标记（*.sln）推荐 .NET 适配器', async () => {
    const dir = makeDir('dotnet-app', ['App.sln']);
    const resp = await handleDapAdapters(buildProps({ cwd: dir }));
    expect(resp.recommendedId).toBe('netcoredbg');
  });

  it('cwd 合法：命中数最高者胜出，同分按登记顺序', async () => {
    const nodeWins = makeDir('mixed-node', ['go.mod', 'package.json', 'tsconfig.json', 'jsconfig.json']);
    const nodeResp = await handleDapAdapters(buildProps({ cwd: nodeWins }));
    expect(nodeResp.recommendedId).toBe('js-debug-adapter');

    const tie = makeDir('mixed-tie', ['Cargo.toml', 'Makefile', 'CMakeLists.txt']);
    const tieResp = await handleDapAdapters(buildProps({ cwd: tie }));
    expect(tieResp.recommendedId).toBe('lldb-dap');
  });

  it('cwd 合法：无任何根标记时省略推荐', async () => {
    const dir = makeDir('empty-dir');
    const resp = await handleDapAdapters(buildProps({ cwd: dir }));
    expect(resp.recommendedId).toBeUndefined();
  });

  it('cwd 合法：仅版本库标记（.git）不产生推荐', async () => {
    const dir = makeDir('only-git');
    mkdirSync(path.join(dir, '.git'), { recursive: true });
    const resp = await handleDapAdapters(buildProps({ cwd: dir }));
    expect(resp.recommendedId).toBeUndefined();
  });
});
