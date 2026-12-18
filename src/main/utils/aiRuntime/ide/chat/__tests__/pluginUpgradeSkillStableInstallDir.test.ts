import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  setProcessSkills,
  IdeSkillUrlHandler,
  setSkillMcpReader,
} from '../ideSkillUrlCore';
import { setSkillRediscoveryHook } from '../ideSkillRediscovery';
import { parseInternalUrl } from '../ideUrlParseCore';
import type { UrlSkillMeta } from '../ideUrlRouterTypes';
import {
  materializeLocalPluginInstall,
  planLocalPluginInstall,
} from '../../plugins/pluginInstallReplaceCore';

/** 构造稳定 installDir 下的插件技能元数据（技能根 = 插件包根） */
function makePluginSkill(installDir: string, slug: string): UrlSkillMeta {
  const skillDir = path.join(installDir, 'skills', slug);
  return {
    name: slug,
    filePath: path.join(skillDir, 'SKILL.md'),
    baseDir: skillDir,
    containRoot: installDir,
  };
}

/** 写入单个技能正文 */
async function writePluginSkill(installDir: string, slug: string, body: string): Promise<void> {
  const skillDir = path.join(installDir, 'skills', slug);
  await fs.mkdir(skillDir, { recursive: true });
  await fs.writeFile(path.join(skillDir, 'SKILL.md'), body, 'utf8');
}

describe('插件升级稳定 installDir：技能读取覆盖验证', () => {
  const handler = new IdeSkillUrlHandler();

  afterEach(() => {
    setProcessSkills([]);
    setSkillRediscoveryHook(undefined);
    setSkillMcpReader(undefined);
  });

  it('同一路径原地替换后读取新版本正文（无需重指）', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-plugin-stable-'));
    const installDir = path.join(root, 'demo-plugin');
    try {
      await writePluginSkill(installDir, 'alpha', '# v1 正文\n');
      const meta = makePluginSkill(installDir, 'alpha');
      setProcessSkills([meta]);
      const v1 = await handler.resolve(parseInternalUrl('skill://alpha'));
      expect(v1.content).toContain('v1 正文');

      // info 升级：同一 installDir 原地替换为新版本（旧文件先清空）
      await fs.rm(installDir, { recursive: true, force: true });
      await writePluginSkill(installDir, 'alpha', '# v2 正文\n');
      const v2 = await handler.resolve(parseInternalUrl('skill://alpha'));
      expect(v2.content).toContain('v2 正文');
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('升级丢弃技能（同路径文件缺失）：普通 Unknown skill 诊断', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-plugin-stable-'));
    const installDir = path.join(root, 'demo-plugin');
    try {
      await writePluginSkill(installDir, 'alpha', '# alpha\n');
      const meta = makePluginSkill(installDir, 'alpha');
      setProcessSkills([meta]);
      const skillFilePath = meta.filePath;
      if (!skillFilePath) {
        throw new Error('expected plugin skill filePath');
      }
      await fs.rm(path.dirname(skillFilePath), { recursive: true, force: true });
      // info 新版本重发现不再提供该技能：无替身时按普通 Unknown skill 结算
      setSkillRediscoveryHook(async () => []);
      await expect(handler.resolve(parseInternalUrl('skill://alpha'))).rejects.toThrow(
        /^Unknown skill: alpha$/,
      );
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});

describe('插件本地直装落位：原子替换语义', () => {
  it('同路径跳过复制', () => {
    const dir = path.join(os.tmpdir(), 'yuna-plugin-same');
    expect(planLocalPluginInstall(dir, dir)).toEqual({ shouldCopy: false, targetDir: path.resolve(dir) });
  });

  it('升级后旧版本遗留文件不残留', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-plugin-replace-'));
    const sourceDir = path.join(root, 'source');
    const targetDir = path.join(root, 'installed');
    try {
      await fs.mkdir(path.join(sourceDir, 'skills', 'beta'), { recursive: true });
      await fs.writeFile(path.join(sourceDir, 'skills', 'beta', 'SKILL.md'), '# beta v2\n', 'utf8');
      await fs.mkdir(path.join(targetDir, 'skills', 'alpha'), { recursive: true });
      await fs.writeFile(path.join(targetDir, 'skills', 'alpha', 'SKILL.md'), '# alpha v1\n', 'utf8');
      await fs.writeFile(path.join(targetDir, 'skills', 'alpha', 'legacy.md'), 'old', 'utf8');

      materializeLocalPluginInstall(sourceDir, targetDir);

      await expect(fs.stat(path.join(targetDir, 'skills', 'alpha'))).rejects.toThrow();
      const beta = await fs.readFile(path.join(targetDir, 'skills', 'beta', 'SKILL.md'), 'utf8');
      expect(beta).toContain('beta v2');
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});
