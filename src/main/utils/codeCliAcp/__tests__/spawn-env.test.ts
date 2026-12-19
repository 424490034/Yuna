// info buildAcpSpawnEnv 测试：mise shims 前置 PATH / 隔离 MISE_* 注入 / 凭证保留 / PATH 去重
// info 系统安装语义（isSystemInstall）：不注入隔离 MISE_*，保留 ambient MISE_*（组装层）；PATH 相同前置平台目录

import { join } from 'node:path';
import { homedir } from 'node:os';
import { delimiter } from 'node:path';
import { buildAcpSpawnEnv } from '../spawn-env';

// info mise shims 目录（与 binaryEnv 布局一致：~/.yuan-platform/bin/mise/shims）
const SHIMS_DIR = join(homedir(), '.yuan-platform', 'bin', 'mise', 'shims');
// info mise bin 目录（~/.yuan-platform/bin）
const MISE_BIN_DIR = join(homedir(), '.yuan-platform', 'bin');

describe('buildAcpSpawnEnv', () => {
  // info 环境快照保存/恢复（防跨用例污染）
  const savedEnv: Record<string, string | undefined> = {};

  beforeEach(() => {
    savedEnv.PATH = process.env.PATH;
    savedEnv.MISE_DATA_DIR = process.env.MISE_DATA_DIR;
  });

  afterEach(() => {
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  });

  // info PATH 前置 mise shims：GUI 主进程 PATH 快照缺 shims 时裸命令名必 ENOENT
  it('托管安装：PATH 以 mise shims 前置且包含 mise bin 与 ambient PATH', () => {
    process.env.PATH = join('C:', 'ambient', 'bin');
    const env = buildAcpSpawnEnv({});
    const segments = env.PATH.split(delimiter);
    expect(segments[0]).toBe(SHIMS_DIR);
    expect(segments).toContain(MISE_BIN_DIR);
    expect(segments).toContain(join('C:', 'ambient', 'bin'));
  });

  // info 隔离 MISE_* 注入：与用户系统级 mise 环境隔离（binaryEnv 同口径）
  it('托管安装：注入隔离 MISE_* 变量', () => {
    const env = buildAcpSpawnEnv({});
    expect(env.MISE_DATA_DIR).toBe(join(MISE_BIN_DIR, 'mise'));
    expect(env.MISE_SHIMS_DIR).toBe(SHIMS_DIR);
    expect(env.MISE_YES).toBe('1');
  });

  // info 凭证 env 保留；凭证层若误带 PATH 不得覆盖合成 PATH
  it('托管安装：凭证 env 保留且不覆盖合成 PATH', () => {
    const env = buildAcpSpawnEnv({ ANTHROPIC_API_KEY: 'sk-x', PATH: join('C:', 'evil') });
    expect(env.ANTHROPIC_API_KEY).toBe('sk-x');
    expect(env.PATH.startsWith(SHIMS_DIR)).toBe(true);
    expect(env.PATH).not.toContain(join('C:', 'evil'));
  });

  // info ambient PATH 与 shims 目录重合时去重（dedupePathSegments）
  it('托管安装：PATH 段去重', () => {
    process.env.PATH = [SHIMS_DIR, join('C:', 'other')].join(delimiter);
    const env = buildAcpSpawnEnv({});
    const segments = env.PATH.split(delimiter);
    expect(segments.filter((s) => s === SHIMS_DIR)).toHaveLength(1);
    expect(segments).toContain(join('C:', 'other'));
  });

  // info ambient 非路径 env 不混入（ambient 基底由 spawner 组装，此处只负责注入层）
  it('托管安装：不含 ambient MISE_URL_REPLACEMENTS（运行期对 mise shim 纯有害）', () => {
    process.env.MISE_URL_REPLACEMENTS = '{"github.com":"mirror"}';
    const env = buildAcpSpawnEnv({});
    expect(env.MISE_URL_REPLACEMENTS).toBeUndefined();
    delete process.env.MISE_URL_REPLACEMENTS;
  });

  // info 系统安装语义：注入层不携带任何隔离 MISE_*
  // info （ambient MISE_* 由 spawner 组装层 envMode=system 保留，本层只负责凭证+PATH）
  it('系统安装：注入层不含隔离 MISE_*（ambient 保留归组装层）', () => {
    const env = buildAcpSpawnEnv({}, { isSystemInstall: true });
    expect(env.MISE_DATA_DIR).toBeUndefined();
    expect(env.MISE_SHIMS_DIR).toBeUndefined();
    expect(env.MISE_YES).toBeUndefined();
  });

  // info 系统安装：PATH 仍前置平台 shims（GUI 快照 PATH 缺平台目录时裸名会被
  // info ambient 同名 cmd wrapper 劫持，npm wrapper 的 acp 握手静默卡死），ambient 兜底
  it('系统安装：PATH 前置 shims 且保留 ambient', () => {
    process.env.PATH = join('C:', 'user', 'bin');
    const env = buildAcpSpawnEnv({}, { isSystemInstall: true });
    const segments = env.PATH.split(delimiter);
    expect(segments[0]).toBe(SHIMS_DIR);
    expect(segments).toContain(join('C:', 'user', 'bin'));
  });

  // info 系统安装：凭证 env 仍注入（系统安装 CLI 同样需要 yuna 网关凭证）
  it('系统安装：凭证 env 保留', () => {
    const env = buildAcpSpawnEnv({ ANTHROPIC_API_KEY: 'sk-x' }, { isSystemInstall: true });
    expect(env.ANTHROPIC_API_KEY).toBe('sk-x');
  });
});
