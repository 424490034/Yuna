// info buildAcpSpawnEnv 测试：mise shims 前置 PATH / 隔离 MISE_* 注入 / 凭证保留 / PATH 去重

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
  const originalPath = process.env.PATH;

  afterEach(() => {
    process.env.PATH = originalPath;
  });

  // info PATH 前置 mise shims：GUI 主进程 PATH 快照缺 shims 时裸命令名必 ENOENT
  it('PATH 以 mise shims 前置且包含 mise bin 与 ambient PATH', () => {
    process.env.PATH = join('C:', 'ambient', 'bin');
    const env = buildAcpSpawnEnv({});
    const segments = env.PATH.split(delimiter);
    expect(segments[0]).toBe(SHIMS_DIR);
    expect(segments).toContain(MISE_BIN_DIR);
    expect(segments).toContain(join('C:', 'ambient', 'bin'));
  });

  // info 隔离 MISE_* 注入：与用户系统级 mise 环境隔离（binaryEnv 同源）
  it('注入隔离 MISE_* 变量', () => {
    const env = buildAcpSpawnEnv({});
    expect(env.MISE_DATA_DIR).toBe(join(MISE_BIN_DIR, 'mise'));
    expect(env.MISE_SHIMS_DIR).toBe(SHIMS_DIR);
    expect(env.MISE_YES).toBe('1');
  });

  // info 凭证 env 保留；凭证层若误带 PATH 不得覆盖合成 PATH
  it('凭证 env 保留且不覆盖合成 PATH', () => {
    const env = buildAcpSpawnEnv({ ANTHROPIC_API_KEY: 'sk-x', PATH: join('C:', 'evil') });
    expect(env.ANTHROPIC_API_KEY).toBe('sk-x');
    expect(env.PATH.startsWith(SHIMS_DIR)).toBe(true);
    expect(env.PATH).not.toContain(join('C:', 'evil'));
  });

  // info ambient PATH 与 shims 目录重合时去重（dedupePathSegments）
  it('PATH 段去重', () => {
    process.env.PATH = [SHIMS_DIR, join('C:', 'other')].join(delimiter);
    const env = buildAcpSpawnEnv({});
    const segments = env.PATH.split(delimiter);
    expect(segments.filter((s) => s === SHIMS_DIR)).toHaveLength(1);
    expect(segments).toContain(join('C:', 'other'));
  });

  // info ambient 非路径 env 不得混入（仅合成层：隔离 MISE_* + 凭证 + PATH）
  it('结果不含 ambient MISE_URL_REPLACEMENTS（运行期对 mise shim 纯有害）', () => {
    process.env.MISE_URL_REPLACEMENTS = '{"github.com":"mirror"}';
    const env = buildAcpSpawnEnv({});
    expect(env.MISE_URL_REPLACEMENTS).toBeUndefined();
    delete process.env.MISE_URL_REPLACEMENTS;
  });
});
