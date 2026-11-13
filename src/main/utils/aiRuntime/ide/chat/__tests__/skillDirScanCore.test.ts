import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { listContainedSkillDirs } from '../skillDirScanCore';

/** 探测环境能否创建目录符号链接 */
async function canCreateDirLink(target: string, linkPath: string): Promise<boolean> {
  try {
    await fs.symlink(target, linkPath, 'dir');
    await fs.rm(linkPath, { force: true, recursive: true });
    return true;
  } catch {
    return false;
  }
}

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

  it('根内符号链接被跟随；根外符号链接被跳过', async () => {
    await fs.mkdir(path.join(root, 'shared', 'beta'), { recursive: true });
    await fs.mkdir(path.join(outside, 'escape'), { recursive: true });
    if (!(await canCreateDirLink(path.join(root, 'shared', 'beta'), path.join(root, 'linked')))) return;
    if (!(await canCreateDirLink(path.join(outside, 'escape'), path.join(root, 'escape')))) return;
    const dirs = await listContainedSkillDirs(root);
    expect(dirs.map((item) => item.name).sort()).toEqual(['linked']);
  });

  it('根不存在时返回空清单', async () => {
    expect(await listContainedSkillDirs(path.join(root, 'missing'))).toEqual([]);
  });
});
