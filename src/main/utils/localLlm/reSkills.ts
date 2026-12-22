/**
 * RE 技能库：随应用打包的技能（resources/local-llm/re-skills）与用户技能目录，懒加载并缓存。
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  MAX_SKILLS,
  MAX_SKILL_BYTES,
  mergeSkills,
  parseSkillFile,
  type Skill,
} from '../../../shared/localLlm/skills';

// 内置技能资源目录名
const BUILTIN_SKILL_ROOT = path.join('resources', 'local-llm', 're-skills');

// 解析内置技能目录
export function bundledSkillsDir(appPath: string, packaged: boolean, resourcesPath?: string): string {
  if (packaged && resourcesPath) return path.join(resourcesPath, BUILTIN_SKILL_ROOT);
  return path.join(appPath, BUILTIN_SKILL_ROOT);
}

// 读取一个技能根目录下的全部 SKILL.md（最多两层）
export async function loadSkillRoot(
  root: string,
  source: Skill['source'],
  warn: (message: string) => void = () => undefined,
): Promise<Skill[]> {
  const out: Skill[] = [];
  const dirs = async (dir: string): Promise<string[]> => {
    try {
      const entries = await fs.readdir(dir, { withFileTypes: true });
      return entries
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .sort();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT' && dir === root) {
        warn(`Skills folder ${root} could not be read: ${(error as Error).message}`);
      }
      return [];
    }
  };
  const readOne = async (folder: string): Promise<void> => {
    const file = path.join(folder, 'SKILL.md');
    try {
      const stat = await fs.stat(file).catch(() => null);
      if (!stat?.isFile()) return;
      if (stat.size > MAX_SKILL_BYTES) {
        warn(`Skill file ${file} skipped: larger than ${MAX_SKILL_BYTES / 1024} KB.`);
        return;
      }
      const raw = await fs.readFile(file);
      if (raw.length > MAX_SKILL_BYTES) {
        warn(`Skill file ${file} skipped: larger than ${MAX_SKILL_BYTES / 1024} KB.`);
        return;
      }
      const parsed = parseSkillFile(raw.toString('utf8'));
      if ('error' in parsed) {
        warn(`Skill file ${file} skipped: ${parsed.error}.`);
        return;
      }
      out.push({ ...parsed.skill, source });
    } catch (error) {
      warn(`Skill file ${file} skipped: ${(error as Error).message}`);
    }
  };
  const full = (): boolean => out.length > MAX_SKILLS * 2;
  for (const a of await dirs(root)) {
    if (full()) break;
    await readOne(path.join(root, a));
    for (const b of await dirs(path.join(root, a))) {
      if (full()) break;
      await readOne(path.join(root, a, b));
    }
  }
  return out;
}

// 技能库依赖
export interface SkillLibraryDeps {
  bundledDir(): string;
  userDir(): string;
  warn?: (message: string) => void;
}

// 技能库（缓存）
export class SkillLibrary {
  private cache: { key: string; skills: Skill[] } | null = null;

  constructor(private readonly deps: SkillLibraryDeps) {}

  // 列出技能（内置 + 用户；同名时用户覆盖内置）
  async list(): Promise<Skill[]> {
    const key = `${this.deps.bundledDir()}|${this.deps.userDir()}`;
    if (this.cache && this.cache.key === key) return this.cache.skills;
    const warn = this.deps.warn ?? ((): void => undefined);
    const bundled = await loadSkillRoot(this.deps.bundledDir(), 'bundled', warn);
    const userDir = this.deps.userDir();
    const user = userDir ? await loadSkillRoot(userDir, 'user', warn) : [];
    const skills = mergeSkills(bundled, user).slice(0, MAX_SKILLS);
    this.cache = { key, skills };
    return skills;
  }

  // 按名字取一个技能
  async get(name: string): Promise<Skill | null> {
    return (await this.list()).find((skill) => skill.name === name) ?? null;
  }

  // 清空缓存（设置变更 / 重新加载）
  reload(): void {
    this.cache = null;
  }
}
