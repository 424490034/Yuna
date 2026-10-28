/**
 * restrictedFolderCore 测试 — 受限目录路径解析五类语义与六类工具命中矩阵
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { expandTildePath, findRestrictedFolderReason } from '../restrictedFolderCore';

/** 创建临时目录根（用例独立目录树，结束后统一清理） */
function makeTempRoot(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

/** 平台可用目录链接（Windows junction 无需管理员权限） */
function symlinkDir(target: string, linkPath: string): void {
  fs.symlinkSync(target, linkPath, process.platform === 'win32' ? 'junction' : 'dir');
}

describe('expandTildePath', () => {
  it('~ 与 ~/ 前缀展开为家目录，其余形态原样返回', () => {
    const home = path.resolve(os.tmpdir(), 'tilde-home');
    expect(expandTildePath('~', home)).toBe(home);
    expect(path.resolve(expandTildePath('~/x', home))).toBe(
      path.resolve(path.join(home, 'x')),
    );
    expect(expandTildePath('/abs/path', home)).toBe('/abs/path');
    expect(expandTildePath('~user/x', home)).toBe('~user/x');
  });
});

describe('findRestrictedFolderReason（AA1 路径解析语义）', () => {
  let workRoot = '';

  beforeAll(() => {
    workRoot = makeTempRoot('restricted-core-');
    fs.mkdirSync(path.join(workRoot, 'secrets'));
    fs.writeFileSync(path.join(workRoot, 'secrets', 'key.txt'), 'k');
    fs.writeFileSync(path.join(workRoot, 'outside.txt'), 'o');
  });

  afterAll(() => {
    fs.rmSync(workRoot, { recursive: true, force: true });
  });

  it('相对路径配置条目按 cwd 解析', () => {
    const reason = findRestrictedFolderReason({
      folders: ['secrets'],
      toolName: 'read_file',
      args: { relPath: 'secrets/key.txt' },
      cwd: workRoot,
    });
    expect(reason).toContain('secrets');
  });

  it('~ 配置条目展开为家目录（家目录内 cwd 命中）', () => {
    const reason = findRestrictedFolderReason({
      folders: ['~'],
      toolName: 'run_command',
      args: {},
      cwd: os.homedir(),
    });
    expect(reason).toBeTruthy();
  });

  it('symlink 路径解析后与真实目录视为同一目录', () => {
    const realDir = path.join(workRoot, 'secrets');
    const linkPath = path.join(workRoot, 'link');
    symlinkDir(realDir, linkPath);
    const reason = findRestrictedFolderReason({
      folders: [realDir],
      toolName: 'read_file',
      args: { path: path.join(linkPath, 'key.txt') },
      cwd: workRoot,
    });
    expect(reason).toBeTruthy();
  });

  it('Windows 大小写折叠：配置与目标大小写不同仍命中', () => {
    const casedDir = path.join(workRoot, 'CaseDir');
    fs.mkdirSync(casedDir);
    fs.writeFileSync(path.join(casedDir, 'x.txt'), 'x');
    const reason = findRestrictedFolderReason({
      folders: [path.join(workRoot, 'casedir')],
      toolName: 'read_file',
      args: { path: path.join(casedDir, 'x.txt') },
      cwd: workRoot,
    });
    if (process.platform === 'win32') {
      expect(reason).toBeTruthy();
    } else {
      expect(reason).toBeUndefined();
    }
  });

  it('兄弟前缀不误配：foo 不覆盖 foobar', () => {
    fs.mkdirSync(path.join(workRoot, 'foo'));
    fs.writeFileSync(path.join(workRoot, 'foo', 'inner.txt'), 'i');
    fs.mkdirSync(path.join(workRoot, 'foobar'));
    fs.writeFileSync(path.join(workRoot, 'foobar', 'x.txt'), 'x');
    const reason = findRestrictedFolderReason({
      folders: [path.join(workRoot, 'foo')],
      toolName: 'read_file',
      args: { path: path.join(workRoot, 'foobar', 'x.txt') },
      cwd: workRoot,
    });
    expect(reason).toBeUndefined();
  });
});

describe('findRestrictedFolderReason（AA2 六类工具命中矩阵）', () => {
  let workRoot = '';
  let secretDir = '';

  beforeAll(() => {
    workRoot = makeTempRoot('restricted-matrix-');
    secretDir = path.join(workRoot, 'secrets');
    fs.mkdirSync(secretDir);
    fs.writeFileSync(path.join(secretDir, 'key.txt'), 'k');
    fs.writeFileSync(path.join(workRoot, 'outside.txt'), 'o');
  });

  afterAll(() => {
    fs.rmSync(workRoot, { recursive: true, force: true });
  });

  /** 简化构造判定入参（默认 cwd = workRoot） */
  const check = (
    toolName: string,
    args: Record<string, unknown>,
    overrides: { folders?: string[]; cwd?: string } = {},
  ): string | undefined =>
    findRestrictedFolderReason({
      folders: overrides.folders ?? [secretDir],
      toolName,
      args,
      ...(overrides.cwd !== undefined ? { cwd: overrides.cwd } : { cwd: workRoot }),
    });

  it('read：目标在受限目录内命中，目标在外不命中', () => {
    expect(check('read_file', { relPath: 'secrets/key.txt' })).toBeTruthy();
    expect(check('read_file', { relPath: 'outside.txt' })).toBeUndefined();
  });

  it('write：目标在受限目录内命中', () => {
    expect(check('write_file', { relPath: 'secrets/new.txt' })).toBeTruthy();
    expect(check('write_file', { relPath: 'other.txt' })).toBeUndefined();
  });

  it('edit：绝对路径目标在受限目录内命中', () => {
    expect(check('edit_file', { path: path.join(secretDir, 'key.txt') })).toBeTruthy();
  });

  it('grep：递归搜索根在受限目录上方命中，根为平级目录不命中', () => {
    expect(check('grep', { path: workRoot })).toBeTruthy();
    const sibling = path.join(workRoot, 'sibling');
    fs.mkdirSync(sibling);
    expect(check('grep', { path: sibling })).toBeUndefined();
  });

  it('glob：搜索根参数在受限目录上方命中', () => {
    expect(check('glob', { directory: workRoot })).toBeTruthy();
  });

  it('bash：按 cwd 判定（cwd 在受限目录内命中，cwd 为父目录不命中）', () => {
    expect(check('run_command', {}, { cwd: secretDir })).toBeTruthy();
    expect(check('run_command', {}, { cwd: workRoot })).toBeUndefined();
  });

  it('无路径未知工具（MCP 类）按 cwd 判定', () => {
    expect(check('mcp__srv__query', {}, { cwd: secretDir })).toBeTruthy();
    expect(check('mcp__srv__query', {}, { cwd: workRoot })).toBeUndefined();
  });

  it('单层列父目录不触发（与递归搜索区分）', () => {
    expect(check('listDirectory', { relPath: workRoot })).toBeUndefined();
  });

  it('受限目录为空或条目全空白时一律不命中', () => {
    expect(check('read_file', { relPath: 'secrets/key.txt' }, { folders: [] })).toBeUndefined();
    expect(
      check('read_file', { relPath: 'secrets/key.txt' }, { folders: ['  ', ''] }),
    ).toBeUndefined();
  });
});
