/**
 * @jest-environment node
 */
// info marketplaceSources 单元测试：五种市场源解析 + git/下载副作用 mock
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cloneRepo, downloadFile, parseMarketplaceInput } from '../marketplaceSources';

// info mock simple-git（clone 副作用不真实执行）
const cloneMock = jest.fn().mockResolvedValue(undefined);
jest.mock('simple-git', () => ({
  simpleGit: jest.fn(() => {
    const git = { env: jest.fn(), clone: cloneMock };
    git.env.mockReturnValue(git);
    return git;
  }),
}));

// info 临时目录（本地 directory/file 源解析用）
let tmpDir: string;

beforeAll(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-mkt-src-'));
  fs.mkdirSync(path.join(tmpDir, 'local-market'));
  fs.writeFileSync(path.join(tmpDir, 'manifest.json'), '{}', 'utf8');
  fs.writeFileSync(path.join(tmpDir, 'not-json.txt'), 'x', 'utf8');
});

afterAll(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe('parseMarketplaceInput 五种源解析', () => {
  test('owner/repo 简写 → github 源', async () => {
    const src = await parseMarketplaceInput('anthropics/claude-code');
    expect(src).toMatchObject({ kind: 'github', repo: 'anthropics/claude-code', raw: 'anthropics/claude-code' });
    expect(src.kind === 'github' && src.ref).toBeFalsy();
  });

  test('owner/repo#ref 简写携带 ref', async () => {
    const src = await parseMarketplaceInput('owner/repo@v1.2.0');
    expect(src).toMatchObject({ kind: 'github', repo: 'owner/repo', ref: 'v1.2.0' });
  });

  test('github.com URL → github 源', async () => {
    const src = await parseMarketplaceInput('https://github.com/owner/repo');
    expect(src).toMatchObject({ kind: 'github', repo: 'owner/repo' });
  });

  test('SSH 形式 git 地址 → git 源（支持 #ref）', async () => {
    const src = await parseMarketplaceInput('git@github.com:owner/repo.git#dev');
    expect(src).toMatchObject({ kind: 'git', url: 'git@github.com:owner/repo.git', ref: 'dev' });
  });

  test('https .git 结尾 URL → git 源（剥离 #fragment）', async () => {
    const src = await parseMarketplaceInput('https://example.com/group/repo.git#v2');
    expect(src).toMatchObject({ kind: 'git', url: 'https://example.com/group/repo.git', ref: 'v2' });
  });

  test('Azure DevOps /_git/ 形式 → git 源', async () => {
    const src = await parseMarketplaceInput('https://dev.azure.com/org/proj/_git/repo');
    expect(src).toMatchObject({ kind: 'git', url: 'https://dev.azure.com/org/proj/_git/repo' });
  });

  test('普通 https 直链 → url 源', async () => {
    const src = await parseMarketplaceInput('https://example.com/marketplace.json');
    expect(src).toMatchObject({ kind: 'url', url: 'https://example.com/marketplace.json' });
  });

  test('本地目录 → directory 源（绝对路径解析）', async () => {
    const src = await parseMarketplaceInput(path.join(tmpDir, 'local-market'));
    expect(src).toMatchObject({ kind: 'directory', path: path.join(tmpDir, 'local-market') });
  });

  test('本地 .json 文件 → file 源', async () => {
    const src = await parseMarketplaceInput(path.join(tmpDir, 'manifest.json'));
    expect(src).toMatchObject({ kind: 'file', path: path.join(tmpDir, 'manifest.json') });
  });

  test('本地非 json 文件报错', async () => {
    await expect(parseMarketplaceInput(path.join(tmpDir, 'not-json.txt'))).rejects.toThrow(/\.json/);
  });

  test('不存在的本地路径报错', async () => {
    await expect(parseMarketplaceInput(path.join(tmpDir, 'missing-dir'))).rejects.toThrow(/does not exist/);
  });

  test('空输入报错', async () => {
    await expect(parseMarketplaceInput('   ')).rejects.toThrow(/empty/);
  });

  test('无法识别的输入报错', async () => {
    await expect(parseMarketplaceInput('just-a-word')).rejects.toThrow(/Unsupported marketplace source/);
  });
});

describe('cloneRepo / downloadFile（副作用 mock）', () => {
  test('github 源构造 https 克隆地址并透传 --depth 1', async () => {
    await cloneRepo({ kind: 'github', repo: 'owner/repo', ref: 'v1' }, path.join(tmpDir, 'target1'));
    expect(cloneMock).toHaveBeenCalledWith('https://github.com/owner/repo.git', path.join(tmpDir, 'target1'), ['--depth', '1', '--branch', 'v1']);
  });

  test('git 源无 ref 时不带 --branch', async () => {
    cloneMock.mockClear();
    await cloneRepo({ kind: 'git', url: 'https://example.com/r.git' }, path.join(tmpDir, 'target2'));
    expect(cloneMock).toHaveBeenCalledWith('https://example.com/r.git', path.join(tmpDir, 'target2'), ['--depth', '1']);
  });

  test('downloadFile 成功落盘', async () => {
    const fetchMock = jest.fn().mockResolvedValue({ ok: true, arrayBuffer: () => Promise.resolve(new TextEncoder().encode('{"name":"m"}').buffer) });
    (global as { fetch: unknown }).fetch = fetchMock;
    const target = path.join(tmpDir, 'downloaded', 'marketplace.json');
    await downloadFile('https://example.com/marketplace.json', target);
    expect(fs.readFileSync(target, 'utf8')).toBe('{"name":"m"}');
  });

  test('downloadFile 非 2xx 报错', async () => {
    (global as { fetch: unknown }).fetch = jest.fn().mockResolvedValue({ ok: false, status: 404, statusText: 'Not Found' });
    await expect(downloadFile('https://example.com/none.json', path.join(tmpDir, 'x.json'))).rejects.toThrow(/404/);
  });
});
