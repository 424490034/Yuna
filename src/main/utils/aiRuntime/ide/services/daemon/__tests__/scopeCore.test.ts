import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  canonicalProjectDir,
  computeScopeKey,
  daemonRuntimeDir,
  daemonRuntimeRoot,
  daemonServiceDir,
  isDaemonScopeKey,
  resolveScopePaths,
  safeServiceName,
} from '../scopeCore';

/** 创建临时目录并在用例结束后清理 */
async function makeTempDir(prefix: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  return dir;
}

/** 作用域键格式：16 位小写十六进制 */
const SCOPE_KEY_PATTERN = /^[0-9a-f]{16}$/;

describe('scopeCore 作用域键形态', () => {
  it('只接受 16 位小写十六进制', () => {
    expect(isDaemonScopeKey('0123456789abcdef')).toBe(true);
    expect(isDaemonScopeKey('0123456789ABCDEF')).toBe(false);
    expect(isDaemonScopeKey('0123456789abcde')).toBe(false);
    expect(isDaemonScopeKey('global')).toBe(false);
  });
});

describe('scopeCore 作用域目录与路径推导', () => {
  it('同一目录不同写法解析出相同的作用域键', async () => {
    const dir = await makeTempDir('scope-core-same-');
    try {
      const spellings = [dir, `${dir}${path.sep}`, path.join(dir, '.')];
      const runtimeDirs = spellings.map((spelling) =>
        daemonRuntimeDir('/userData', canonicalProjectDir(spelling)),
      );
      expect(new Set(runtimeDirs).size).toBe(1);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('不同目录解析出不同的作用域键且键格式合法', async () => {
    const dirA = await makeTempDir('scope-core-a-');
    const dirB = await makeTempDir('scope-core-b-');
    try {
      const keyA = computeScopeKey(canonicalProjectDir(dirA));
      const keyB = computeScopeKey(canonicalProjectDir(dirB));
      expect(keyA).toMatch(SCOPE_KEY_PATTERN);
      expect(keyB).toMatch(SCOPE_KEY_PATTERN);
      expect(keyA).not.toBe(keyB);
    } finally {
      await fs.rm(dirA, { recursive: true, force: true });
      await fs.rm(dirB, { recursive: true, force: true });
    }
  });

  it('canonicalProjectDir 对不存在的路径返回解析后的绝对路径且不抛错', () => {
    const missing = path.join(os.tmpdir(), 'scope-core-not-exist-xyz', 'nested');
    const canonical = canonicalProjectDir(missing);
    expect(path.isAbsolute(canonical)).toBe(true);
    expect(canonical).toBe(path.resolve(missing));
  });

  it('canonicalProjectDir 对已存在目录返回真实路径', async () => {
    const dir = await makeTempDir('scope-core-real-');
    try {
      const linkLike = path.join(dir, 'child');
      await fs.mkdir(linkLike, { recursive: true });
      const canonical = canonicalProjectDir(linkLike);
      const real = await fs.realpath(linkLike);
      expect(canonical).toBe(real);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('运行时根目录位于 userDataDir 的 run/daemons 下', () => {
    const root = daemonRuntimeRoot(path.join('/userData', 'app'));
    expect(root).toBe(path.join('/userData', 'app', 'run', 'daemons'));
  });

  it('作用域运行时目录为运行时根目录下的作用域键子目录', () => {
    const canonical = path.join('/projects', 'demo');
    const runtimeDir = daemonRuntimeDir('/userData', canonical);
    expect(runtimeDir).toBe(path.join('/userData', 'run', 'daemons', computeScopeKey(canonical)));
  });

  it('服务目录位于运行时目录的 daemons 子目录并使用安全名', () => {
    const runtimeDir = path.join('/userData', 'run', 'daemons', 'abc123');
    const serviceDir = daemonServiceDir(runtimeDir, 'my/service');
    expect(serviceDir).toBe(path.join(runtimeDir, 'daemons', 'my_service'));
  });

  it('resolveScopePaths 将令牌/租约/端点/端口文件直接放在运行时目录', () => {
    const paths = resolveScopePaths({
      userDataDir: '/userData',
      canonicalDir: path.join('/projects', 'demo'),
    });
    expect(paths.runtimeDir).toBe(
      daemonRuntimeDir('/userData', path.join('/projects', 'demo')),
    );
    expect(paths.servicesRoot).toBe(path.join(paths.runtimeDir, 'daemons'));
    expect(path.dirname(paths.tokenPath)).toBe(paths.runtimeDir);
    expect(path.dirname(paths.leasePath)).toBe(paths.runtimeDir);
    expect(path.dirname(paths.endpointPath)).toBe(paths.runtimeDir);
    expect(path.dirname(paths.portPath)).toBe(paths.runtimeDir);
  });

  it('safeServiceName 替换路径分隔符与非法字符且结果非空', () => {
    expect(safeServiceName('a/b\\c')).toBe('a_b_c');
    expect(safeServiceName('bad:name*?')).toBe('bad_name__');
    expect(safeServiceName('   ')).toBe('unnamed');
    expect(safeServiceName('')).toBe('unnamed');
    expect(safeServiceName('..')).toBe('unnamed');
  });
});
