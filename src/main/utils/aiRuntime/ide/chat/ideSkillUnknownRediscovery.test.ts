import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { IdeSkillUrlHandler, setProcessSkills } from './ideSkillUrlCore';
import {
  resetUnknownSkillRediscoveryWindow,
  setSkillRediscoveryHook,
} from './ideSkillRediscovery';
import type { UrlSkillMeta } from './ideUrlRouterTypes';
import { parseInternalUrl } from './ideUrlParseCore';

/** 创建单技能目录并返回元数据 */
async function makeSkill(root: string, name: string): Promise<UrlSkillMeta> {
  const dir = path.join(root, name);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'SKILL.md'), `# ${name} 正文\n`, 'utf8');
  return { name, filePath: path.join(dir, 'SKILL.md'), baseDir: dir };
}

describe('skill:// 未知名重发现', () => {
  const handler = new IdeSkillUrlHandler();
  let root: string;

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-skill-unknown-'));
    setProcessSkills([]);
    resetUnknownSkillRediscoveryWindow();
  });

  afterEach(async () => {
    setProcessSkills([]);
    setSkillRediscoveryHook(undefined);
    resetUnknownSkillRediscoveryWindow();
    await fs.rm(root, { recursive: true, force: true });
  });

  it('未知名触发重发现后按新清单读取', async () => {
    let calls = 0;
    setSkillRediscoveryHook(async () => {
      calls += 1;
      return [await makeSkill(root, 'new-skill')];
    });
    const body = await handler.resolve(parseInternalUrl('skill://new-skill'));
    expect(body.content).toContain('new-skill 正文');
    expect(calls).toBe(1);
  });

  it('重发现仍无该名时保持 Unknown skill 诊断', async () => {
    setSkillRediscoveryHook(async () => [await makeSkill(root, 'other')]);
    await expect(handler.resolve(parseInternalUrl('skill://ghost'))).rejects.toThrow(
      /Unknown skill: ghost/,
    );
  });

  it('并发未知名 miss 共享同一轮重发现', async () => {
    let calls = 0;
    setSkillRediscoveryHook(async () => {
      calls += 1;
      await new Promise((resolve) => setTimeout(resolve, 10));
      return [];
    });
    await Promise.all([
      handler.resolve(parseInternalUrl('skill://ghost-a')).catch(() => undefined),
      handler.resolve(parseInternalUrl('skill://ghost-b')).catch(() => undefined),
    ]);
    expect(calls).toBe(1);
  });

  it('节流窗口内重复未知名只触发一次；重置窗口后再次触发', async () => {
    let calls = 0;
    setSkillRediscoveryHook(async () => {
      calls += 1;
      return [];
    });
    await expect(handler.resolve(parseInternalUrl('skill://ghost-1'))).rejects.toThrow(/Unknown skill/);
    await expect(handler.resolve(parseInternalUrl('skill://ghost-2'))).rejects.toThrow(/Unknown skill/);
    expect(calls).toBe(1);
    resetUnknownSkillRediscoveryWindow();
    await expect(handler.resolve(parseInternalUrl('skill://ghost-3'))).rejects.toThrow(/Unknown skill/);
    expect(calls).toBe(2);
  });
});
