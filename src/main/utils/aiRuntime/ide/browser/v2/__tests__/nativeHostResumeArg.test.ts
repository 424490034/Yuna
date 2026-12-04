/**
 * @jest-environment node
 */
// info 原生宿主恢复参数测试：启动参数解析、非法路径失败即报错、非预期目录拒绝

import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

const requireFromHere = createRequire(__filename);

/** 原生主机核心脚本接口 */
interface HostCore {
  RESUME_ARG_PREFIX: string;
  parseResumeLaunchArgs(
    argv: string[],
    options?: { home?: string; roots?: string[] },
  ): string | null;
  isPathWithinRoots(target: string, roots: string[]): boolean;
}

/** 加载原生主机核心脚本 */
function loadHostCore(): HostCore {
  return requireFromHere(
    path.resolve(process.cwd(), 'resources', 'browser-relay', 'native-host', 'host-core.js'),
  ) as HostCore;
}

/** 测试根目录 */
const HOME = os.tmpdir();

/** 允许根目录 */
const ROOTS = [HOME];

/** 有效会话文件路径 */
const VALID_PATH = path.join(HOME, 'sessions', 'thread-1.jsonl');

describe('原生宿主恢复参数', () => {
  const core = loadHostCore();

  it('解析有效恢复参数并保持 host-core 产出的参数格式', () => {
    expect(core.RESUME_ARG_PREFIX).toBe('--yuna-browser-resume=');
    expect(
      core.parseResumeLaunchArgs([core.RESUME_ARG_PREFIX + VALID_PATH], {
        home: HOME,
        roots: ROOTS,
      }),
    ).toBe(path.normalize(VALID_PATH));
    expect(core.parseResumeLaunchArgs([], { home: HOME, roots: ROOTS })).toBeNull();
  });

  it('拒绝空值、相对路径、URL、控制字符与路径穿越', () => {
    const invalid = [
      core.RESUME_ARG_PREFIX,
      core.RESUME_ARG_PREFIX + 'sessions/a.jsonl',
      core.RESUME_ARG_PREFIX + 'file:///sessions/a.jsonl',
      core.RESUME_ARG_PREFIX + 'bad\u0000path',
      core.RESUME_ARG_PREFIX + path.join(HOME, '..', 'secret.jsonl'),
    ];
    for (const arg of invalid) {
      expect(() => core.parseResumeLaunchArgs([arg], { home: HOME, roots: ROOTS })).toThrow();
    }
  });

  it('拒绝非预期目录', () => {
    const outside = path.join(path.parse(HOME).root, 'outside', 'a.jsonl');
    expect(core.isPathWithinRoots(VALID_PATH, ROOTS)).toBe(true);
    expect(core.isPathWithinRoots(outside, ROOTS)).toBe(false);
    expect(() =>
      core.parseResumeLaunchArgs([core.RESUME_ARG_PREFIX + outside], {
        home: HOME,
        roots: ROOTS,
      }),
    ).toThrow();
  });
});
