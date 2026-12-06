/**
 * @jest-environment node
 */
// info marketplaceSources 单元测试：五种市场源解析 + git/下载副作用 mock
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  cleanupMarketplaceReplacementResidues,
  cloneRepo,
  copyPathReplacing,
  downloadFile,
  materializeMarketplaceSourceToTemp,
  parseMarketplaceInput,
} from '../marketplaceSources';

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

  test('git: GitHub 简写 → github 源', async () => {
    const src = await parseMarketplaceInput('git:github.com/owner/repo');
    expect(src).toMatchObject({ kind: 'github', repo: 'owner/repo', raw: 'git:github.com/owner/repo' });
  });

  test('git: SSH 地址 → git 源（支持 @ref）', async () => {
    const src = await parseMarketplaceInput('git:git@github.com:owner/repo@v1');
    expect(src).toMatchObject({ kind: 'git', url: 'git@github.com:owner/repo', ref: 'v1' });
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

  test('git+https 官方 index 地址 → git 源（path/ref 拆解）', async () => {
    const src = await parseMarketplaceInput('git+https://example.com/repo.git?path=index.json&ref=main');
    expect(src).toMatchObject({ kind: 'git', url: 'https://example.com/repo.git', path: 'index.json', ref: 'main' });
    const plain = await parseMarketplaceInput('git+https://example.com/repo.git');
    expect(plain).toMatchObject({ kind: 'git', url: 'https://example.com/repo.git' });
    expect(plain.kind === 'git' && plain.path).toBeFalsy();
  });

  test('git+https index path 越界拒绝', async () => {
    await expect(parseMarketplaceInput('git+https://example.com/repo.git?path=../escape.json')).rejects.toThrow(/escapes/);
  });

  test('非 .json 的 http(s) 仓库地址（GitLab 等）→ git 源', async () => {
    const src = await parseMarketplaceInput('https://gitlab.com/group/repo');
    expect(src).toMatchObject({ kind: 'git', url: 'https://gitlab.com/group/repo' });
  });

  test('非 .json 的 http(s) 仓库地址支持 #ref', async () => {
    const src = await parseMarketplaceInput('https://gitlab.com/group/repo#main');
    expect(src).toMatchObject({ kind: 'git', url: 'https://gitlab.com/group/repo', ref: 'main' });
  });

  test('.json 直链大小写不敏感识别为 url 源', async () => {
    const src = await parseMarketplaceInput('https://example.com/marketplace.JSON');
    expect(src).toMatchObject({ kind: 'url', url: 'https://example.com/marketplace.JSON' });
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

describe('materializeMarketplaceSourceToTemp 市场 index 转换', () => {
  test('直链下载到 format:1 index 就地转换为 marketplace.json', async () => {
    const indexJson = JSON.stringify({
      format: 1,
      title: { 'zh-CN': '演示市场' },
      plugins: [
        {
          name: 'pkg-a',
          versions: [{ version: '1.0.0', source: { type: 'npm' } }],
        },
      ],
    });
    (global as { fetch: unknown }).fetch = jest.fn().mockResolvedValue({
      ok: true,
      arrayBuffer: () => Promise.resolve(new TextEncoder().encode(indexJson).buffer),
    });

    const materialized = await materializeMarketplaceSourceToTemp({ kind: 'url', url: 'https://example.com/index.json', raw: 'https://example.com/index.json' });
    try {
      expect(fs.existsSync(materialized.manifestPath)).toBe(true);
      const manifest = JSON.parse(fs.readFileSync(materialized.manifestPath, 'utf8'));
      expect(manifest.name).toBe('演示市场');
      expect(manifest.plugins[0]).toMatchObject({ name: 'pkg-a', version: '1.0.0', source: { source: 'npm', spec: 'pkg-a@1.0.0' } });
    } finally {
      materialized.cleanup();
    }
  });

  test('非法 index 在物化阶段报错（携带 JSON path）', async () => {
    (global as { fetch: unknown }).fetch = jest.fn().mockResolvedValue({
      ok: true,
      arrayBuffer: () => Promise.resolve(new TextEncoder().encode('{"format":1,"plugins":[{"name":"x","versions":[{"version":"bad","source":{"type":"npm"}}]}]}').buffer),
    });
    await expect(
      materializeMarketplaceSourceToTemp({ kind: 'url', url: 'https://example.com/index.json', raw: 'https://example.com/index.json' }),
    ).rejects.toThrow(/must be an exact SemVer version/);
  });

  test('普通 marketplace.json 直链不触发转换', async () => {
    (global as { fetch: unknown }).fetch = jest.fn().mockResolvedValue({
      ok: true,
      arrayBuffer: () => Promise.resolve(new TextEncoder().encode('{"name":"plain","plugins":[{"name":"demo","source":"./a"}]}').buffer),
    });
    const materialized = await materializeMarketplaceSourceToTemp({ kind: 'url', url: 'https://example.com/marketplace.json', raw: 'x' });
    try {
      const manifest = JSON.parse(fs.readFileSync(materialized.manifestPath, 'utf8'));
      expect(manifest.name).toBe('plain');
      expect(manifest.plugins[0].source).toBe('./a');
    } finally {
      materialized.cleanup();
    }
  });
});

describe('copyPathReplacing 原子切换', () => {
  test('目录替换后内容完整且不残留临时目录', () => {
    const source = path.join(tmpDir, 'replace-src');
    const target = path.join(tmpDir, 'replace-target');
    fs.mkdirSync(source, { recursive: true });
    fs.mkdirSync(target, { recursive: true });
    fs.writeFileSync(path.join(source, 'plugin.json'), '{"name":"new"}', 'utf8');
    fs.writeFileSync(path.join(target, 'plugin.json'), '{"name":"old"}', 'utf8');

    copyPathReplacing(source, target);

    expect(fs.readFileSync(path.join(target, 'plugin.json'), 'utf8')).toBe('{"name":"new"}');
    const leftovers = fs.readdirSync(tmpDir).filter((name) => name.includes('.staging') || name.includes('.previous'));
    expect(leftovers).toHaveLength(0);
  });

  test('目录复制剔除 node_modules 与 .git（依赖由物化器接管）', () => {
    const source = path.join(tmpDir, 'replace-deps-src');
    const target = path.join(tmpDir, 'replace-deps-target');
    // info 源目录带 node_modules（pnpm 符号链接形态）：复制期间无法普通权限遍历
    fs.mkdirSync(path.join(source, 'node_modules', '.pnpm'), { recursive: true });
    fs.mkdirSync(path.join(source, '.git'), { recursive: true });
    fs.writeFileSync(path.join(source, 'package.json'), '{"name":"dep"}', 'utf8');
    // info junction 普通权限可建：模拟 pnpm node_modules 内的目录链接形态
    fs.symlinkSync(path.join(source, 'package.json'), path.join(source, 'node_modules', '.pnpm', 'nested'), 'junction');

    copyPathReplacing(source, target);

    expect(fs.readFileSync(path.join(target, 'package.json'), 'utf8')).toBe('{"name":"dep"}');
    expect(fs.existsSync(path.join(target, 'node_modules'))).toBe(false);
    expect(fs.existsSync(path.join(target, '.git'))).toBe(false);
  });

  test('文件替换覆盖已有内容', () => {
    const source = path.join(tmpDir, 'replace-src.json');
    const target = path.join(tmpDir, 'replace-target.json');
    fs.writeFileSync(source, '{"v":2}', 'utf8');
    fs.writeFileSync(target, '{"v":1}', 'utf8');

    copyPathReplacing(source, target);

    expect(fs.readFileSync(target, 'utf8')).toBe('{"v":2}');
  });

  test('切换失败时回滚旧目录，目标仍可用', () => {
    const source = path.join(tmpDir, 'replace-rollback-src');
    const target = path.join(tmpDir, 'replace-rollback-target');
    fs.mkdirSync(source, { recursive: true });
    fs.mkdirSync(target, { recursive: true });
    fs.writeFileSync(path.join(source, 'plugin.json'), '{"name":"new"}', 'utf8');
    fs.writeFileSync(path.join(target, 'plugin.json'), '{"name":"old"}', 'utf8');

    const originalRename = fs.renameSync;
    const renameSpy = jest.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
      if (String(from).includes('.staging') && String(to) === target) {
        const error = new Error('EIO: simulated swap failure') as NodeJS.ErrnoException;
        error.code = 'EIO';
        throw error;
      }
      return originalRename(from, to);
    });
    try {
      expect(() => copyPathReplacing(source, target)).toThrow(/EIO/);
    } finally {
      renameSpy.mockRestore();
    }
    // info 切换失败后旧目录被回滚，运行中的插件资源不丢失
    expect(fs.readFileSync(path.join(target, 'plugin.json'), 'utf8')).toBe('{"name":"old"}');
  });
});

describe('残留清扫', () => {
  test('清理超过时限的本模块残留，保留新鲜与无关目录', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-replace-residue-'));
    const staleStaging = path.join(root, `demo.${process.pid}.1000.staging`);
    const stalePrevious = path.join(root, `demo.${process.pid}.1000.previous`);
    const freshStaging = path.join(root, `demo.${process.pid}.${Date.now()}.staging`);
    const unrelated = path.join(root, 'other.staging');
    for (const dir of [staleStaging, stalePrevious, freshStaging, unrelated]) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const old = new Date(Date.now() - 60 * 60 * 1000);
    fs.utimesSync(staleStaging, old, old);
    fs.utimesSync(stalePrevious, old, old);

    cleanupMarketplaceReplacementResidues(root, { minAgeMs: 10 * 60 * 1000 });

    expect(fs.existsSync(staleStaging)).toBe(false);
    expect(fs.existsSync(stalePrevious)).toBe(false);
    expect(fs.existsSync(freshStaging)).toBe(true);
    expect(fs.existsSync(unrelated)).toBe(true);
    fs.rmSync(root, { recursive: true, force: true });
  });

  test('替换前顺带清理同目标的陈年残留', () => {
    const source = path.join(tmpDir, 'replace-clean-src');
    const target = path.join(tmpDir, 'replace-clean-target');
    fs.mkdirSync(source, { recursive: true });
    fs.writeFileSync(path.join(source, 'plugin.json'), '{"name":"new"}', 'utf8');
    const stale = path.join(tmpDir, `replace-clean-target.${process.pid}.1000.staging`);
    fs.mkdirSync(stale, { recursive: true });
    const old = new Date(Date.now() - 60 * 60 * 1000);
    fs.utimesSync(stale, old, old);

    copyPathReplacing(source, target);

    expect(fs.existsSync(stale)).toBe(false);
    expect(fs.readFileSync(path.join(target, 'plugin.json'), 'utf8')).toBe('{"name":"new"}');
  });
});
