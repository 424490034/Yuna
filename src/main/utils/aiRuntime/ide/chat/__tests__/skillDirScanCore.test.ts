import * as fsSync from 'node:fs';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { aiLogger } from '../../../../logger';
import { listContainedSkillDirs, resolveContainedSkillFile } from '../skillDirScanCore';

/** 创建目录符号链接：Windows 原生链接无权限时回退 junction */
function createDirSymlinkSync(target: string, linkPath: string): void {
  try {
    fsSync.symlinkSync(target, linkPath, 'dir');
  } catch (error) {
    if (process.platform !== 'win32') {
      throw error;
    }
    fsSync.symlinkSync(target, linkPath, 'junction');
  }
}

/** 探测环境能否创建指定类型的符号链接 */
function detectSymlinkSupport(type: 'dir' | 'file'): boolean {
  const probeRoot = fsSync.mkdtempSync(path.join(os.tmpdir(), 'yuna-symlink-probe-'));
  try {
    const target = path.join(probeRoot, type === 'dir' ? 'target' : 'target.txt');
    if (type === 'dir') {
      fsSync.mkdirSync(target);
      createDirSymlinkSync(target, path.join(probeRoot, 'link'));
    } else {
      fsSync.writeFileSync(target, 'probe', 'utf8');
      fsSync.symlinkSync(target, path.join(probeRoot, 'link'), type);
    }
    return true;
  } catch {
    return false;
  } finally {
    fsSync.rmSync(probeRoot, { recursive: true, force: true });
  }
}

/** 当前环境是否支持目录符号链接 */
const supportsDirSymlink = detectSymlinkSupport('dir');
/** 当前环境是否支持文件符号链接 */
const supportsFileSymlink = detectSymlinkSupport('file');
/** 目录符号链接用例（不支持时显式跳过） */
const itWithDirSymlink = supportsDirSymlink ? it : it.skip;
/** 文件符号链接用例（不支持时显式跳过） */
const itWithFileSymlink = supportsFileSymlink ? it : it.skip;

describe('技能目录扫描符号链接边界', () => {
  let root: string;
  let outside: string;

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-skill-scan-'));
    outside = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-skill-scan-out-'));
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
    await fs.rm(outside, { recursive: true, force: true });
  });

  it('普通技能目录正常返回', async () => {
    await fs.mkdir(path.join(root, 'alpha'), { recursive: true });
    const dirs = await listContainedSkillDirs(root);
    expect(dirs.map((item) => item.name)).toEqual(['alpha']);
    expect(dirs[0]?.dir).toBe(path.join(root, 'alpha'));
  });

  itWithDirSymlink('根内符号链接被跟随；根外符号链接被跳过', async () => {
    await fs.mkdir(path.join(root, 'shared', 'beta'), { recursive: true });
    await fs.mkdir(path.join(outside, 'escape'), { recursive: true });
    createDirSymlinkSync(path.join(root, 'shared', 'beta'), path.join(root, 'linked'));
    createDirSymlinkSync(path.join(outside, 'escape'), path.join(root, 'escape'));
    const dirs = await listContainedSkillDirs(root);
    expect(dirs.map((item) => item.name).sort()).toEqual(['linked', 'shared']);
  });

  it('根不存在时返回空清单', async () => {
    expect(await listContainedSkillDirs(path.join(root, 'missing'))).toEqual([]);
  });

  it('普通 SKILL.md 位于根内时返回可读路径', async () => {
    const skillDir = path.join(root, 'alpha');
    await fs.mkdir(skillDir, { recursive: true });
    const skillFile = path.join(skillDir, 'SKILL.md');
    await fs.writeFile(skillFile, '# alpha', 'utf8');
    const resolved = await resolveContainedSkillFile(root, skillDir);
    expect(resolved).toEqual({ filePath: skillFile, escaped: false });
  });

  it('SKILL.md 缺失时返回空且不触发逃逸告警', async () => {
    const skillDir = path.join(root, 'alpha');
    await fs.mkdir(skillDir, { recursive: true });
    const warnSpy = jest.spyOn(aiLogger, 'warn').mockImplementation(() => undefined);
    try {
      const resolved = await resolveContainedSkillFile(root, skillDir);
      expect(resolved).toEqual({ filePath: null, escaped: false });
      expect(warnSpy).not.toHaveBeenCalled();
    } finally {
      warnSpy.mockRestore();
    }
  });

  itWithFileSymlink('SKILL.md 符号链接逃逸根外时拒绝读取且仅告警一次', async () => {
    const skillDir = path.join(root, 'alpha');
    await fs.mkdir(skillDir, { recursive: true });
    const outsideFile = path.join(outside, 'SKILL.md');
    await fs.writeFile(outsideFile, '# outside', 'utf8');
    await fs.symlink(outsideFile, path.join(skillDir, 'SKILL.md'), 'file');
    const warnSpy = jest.spyOn(aiLogger, 'warn').mockImplementation(() => undefined);
    try {
      const first = await resolveContainedSkillFile(root, skillDir);
      const second = await resolveContainedSkillFile(root, skillDir);
      expect(first).toEqual({ filePath: null, escaped: true });
      expect(second).toEqual({ filePath: null, escaped: true });
      expect(warnSpy).toHaveBeenCalledTimes(1);
    } finally {
      warnSpy.mockRestore();
    }
  });
});
