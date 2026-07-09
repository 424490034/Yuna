/* eslint-disable no-console */
/**
 * Skill Config Utilities
 * Direct read/write access to skill configuration in ~/.openclaw/openclaw.json
 * This bypasses the Gateway RPC for faster and more reliable config updates.
 *
 * All file I/O uses async fs/promises to avoid blocking the main thread.
 */
import { readFile, writeFile, access, mkdir, readdir, rm } from 'fs/promises';
import { existsSync } from 'fs';
import { constants } from 'fs';
import { join } from 'path';
import { homedir } from 'os';
import { app } from 'electron';
import { getOpenClawDir, getOpenClawResolvedDir, getResourcesDir } from './paths';
import { logger } from './logger';
import { cpAsyncSafe } from './plugin-install';
import { withConfigLock } from './config-mutex';

const OPENCLAW_CONFIG_PATH = join(homedir(), '.openclaw', 'openclaw.json');

// info OpenClaw 内置技能白名单：仅这些内置 skill 会被加载到 aiRuntime
// info 与 trimBundledOpenClawSkills 的清理策略保持一致，避免两份不同步
export const BUNDLED_OPENCLAW_SKILL_ALLOWLIST = new Set(['skill-creator']);

interface SkillEntry {
  enabled?: boolean;
  apiKey?: string;
  env?: Record<string, string>;
}

/** 技能配置更新类型（供 local-skill-service 使用） */
export type SkillConfigUpdates = SkillEntry;

interface OpenClawConfig {
  skills?: {
    entries?: Record<string, SkillEntry>;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

interface PreinstalledSkillSpec {
  slug: string;
  version?: string;
  autoEnable?: boolean;
}

interface PreinstalledManifest {
  skills?: PreinstalledSkillSpec[];
}

interface PreinstalledLockEntry {
  slug: string;
  version?: string;
}

interface PreinstalledLockFile {
  skills?: PreinstalledLockEntry[];
}

interface PreinstalledMarker {
  source: 'yuanx-preinstalled';
  slug: string;
  version: string;
  installedAt: string;
}

async function fileExists(p: string): Promise<boolean> {
  try {
    await access(p, constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * Read the current OpenClaw config
 */
async function readConfig(): Promise<OpenClawConfig> {
  if (!(await fileExists(OPENCLAW_CONFIG_PATH))) {
    return {};
  }
  try {
    const raw = await readFile(OPENCLAW_CONFIG_PATH, 'utf-8');
    return JSON.parse(raw);
  } catch (err) {
    console.error('Failed to read openclaw config:', err);
    return {};
  }
}

/**
 * Write the OpenClaw config
 */
async function writeConfig(config: OpenClawConfig): Promise<void> {
  const json = JSON.stringify(config, null, 2);
  await writeFile(OPENCLAW_CONFIG_PATH, json, 'utf-8');
}

/**
 * 批量设置多个技能的启用/禁用状态
 * 直接写入 ~/.openclaw/openclaw.json
 */
export async function setSkillsEnabled(
  skillKeys: string[],
  enabled: boolean,
): Promise<void> {
  if (skillKeys.length === 0) {
    return;
  }
  return withConfigLock(async () => {
    const config = await readConfig();
    if (!config.skills) {
      config.skills = {};
    }
    if (!config.skills.entries) {
      config.skills.entries = {};
    }
    for (const skillKey of skillKeys) {
      const entry = config.skills.entries[skillKey] || {};
      entry.enabled = enabled;
      config.skills.entries[skillKey] = entry;
    }
    await writeConfig(config);
  });
}

/**
 * Get skill config
 */
export async function getSkillConfig(
  skillKey: string,
): Promise<SkillEntry | undefined> {
  const config = await readConfig();
  return config.skills?.entries?.[skillKey];
}

/**
 * 判断技能配置条目是否为空（无实际配置内容）
 * 仅 enabled、apiKey、env 都不存在或无效时返回 true
 */
function isEmptySkillEntry(entry: SkillEntry | undefined): boolean {
  if (!entry) return true;
  const hasEnabled = typeof entry.enabled === 'boolean';
  const hasApiKey = typeof entry.apiKey === 'string' && entry.apiKey.trim().length > 0;
  const hasEnv = !!entry.env && Object.keys(entry.env).length > 0;
  return !hasEnabled && !hasApiKey && !hasEnv;
}

/**
 * Update skill config (enabled, apiKey and env)
 */
export async function updateSkillConfig(
  skillKey: string,
  updates: SkillConfigUpdates,
): Promise<{ success: boolean; error?: string }> {
  try {
    return await withConfigLock(async () => {
      const config = await readConfig();

      // Ensure skills.entries exists
      if (!config.skills) {
        config.skills = {};
      }
      if (!config.skills.entries) {
        config.skills.entries = {};
      }

      // Get or create skill entry
      const entry = config.skills.entries[skillKey] || {};

      // Update enabled
      if (updates.enabled !== undefined) {
        entry.enabled = updates.enabled;
      }

      // Update apiKey
      if (updates.apiKey !== undefined) {
        const trimmed = updates.apiKey.trim();
        if (trimmed) {
          entry.apiKey = trimmed;
        } else {
          delete entry.apiKey;
        }
      }

      // Update env
      if (updates.env !== undefined) {
        const newEnv: Record<string, string> = {};

        for (const [key, value] of Object.entries(updates.env)) {
          const trimmedKey = key.trim();
          if (!trimmedKey) continue;

          const trimmedVal = value.trim();
          if (trimmedVal) {
            newEnv[trimmedKey] = trimmedVal;
          }
        }

        if (Object.keys(newEnv).length > 0) {
          entry.env = newEnv;
        } else {
          delete entry.env;
        }
      }

      // Clean up empty entries
      if (isEmptySkillEntry(entry)) {
        delete config.skills.entries[skillKey];
      } else {
        config.skills.entries[skillKey] = entry;
      }

      await writeConfig(config);
      return { success: true };
    });
  } catch (err) {
    console.error('Failed to update skill config:', err);
    return { success: false, error: String(err) };
  }
}

/**
 * Get all skill configs (for syncing to frontend)
 */
export async function getAllSkillConfigs(): Promise<
  Record<string, SkillEntry>
> {
  const config = await readConfig();
  return config.skills?.entries || {};
}

/**
 * 批量移除指定技能的配置项
 */
export async function removeSkillConfigs(skillKeys: string[]): Promise<{ success: boolean; removed: number; error?: string }> {
  try {
    return await withConfigLock(async () => {
      const config = await readConfig();
      const existingEntries = config.skills?.entries || {};
      const normalizedSkillKeys = skillKeys
        .map((skillKey) => skillKey.trim())
        .filter(Boolean);
      const removed = normalizedSkillKeys.filter((skillKey) =>
        Object.prototype.hasOwnProperty.call(existingEntries, skillKey),
      ).length;

      if (removed === 0) {
        return { success: true, removed: 0 };
      }

      const updates = normalizedSkillKeys.map((skillKey) => ({
        skillKey,
        remove: true,
      }));
      applySkillConfigUpdates(config, updates);
      await writeConfig(config);
      return { success: true, removed };
    });
  } catch (err) {
    console.error('Failed to remove skill configs:', err);
    return { success: false, removed: 0, error: String(err) };
  }
}

/**
 * 将配置更新应用到配置对象（同步操作，不上锁）
 * 支持 enabled、apiKey、env 和 remove 操作
 */
function applySkillConfigUpdates(
  config: OpenClawConfig,
  updates: Array<{ skillKey: string; remove?: boolean } & SkillConfigUpdates>,
): void {
  if (!config.skills) {
    config.skills = {};
  }
  if (!config.skills.entries) {
    config.skills.entries = {};
  }

  for (const update of updates) {
    const skillKey = update.skillKey.trim();
    if (!skillKey) continue;

    if (update.remove) {
      delete config.skills.entries[skillKey];
      continue;
    }

    const entry = config.skills.entries[skillKey] || {};

    if (update.enabled !== undefined) {
      entry.enabled = update.enabled;
    }

    if (update.apiKey !== undefined) {
      entry.apiKey = update.apiKey.trim() || undefined;
      if (!entry.apiKey) delete entry.apiKey;
    }

    if (update.env !== undefined) {
      const newEnv: Record<string, string> = {};

      for (const [key, value] of Object.entries(update.env)) {
        const trimmedKey = key.trim();
        if (!trimmedKey) continue;

        const trimmedVal = value.trim();
        if (trimmedVal) {
          newEnv[trimmedKey] = trimmedVal;
        }
      }

      if (Object.keys(newEnv).length > 0) {
        entry.env = newEnv;
      } else {
        delete entry.env;
      }
    }

    if (isEmptySkillEntry(entry)) {
      delete config.skills.entries[skillKey];
    } else {
      config.skills.entries[skillKey] = entry;
    }
  }

  // Clean up empty structures
  if (config.skills.entries && Object.keys(config.skills.entries).length === 0) {
    delete config.skills.entries;
  }
  if (config.skills && Object.keys(config.skills).length === 0) {
    delete config.skills;
  }
}

/**
 * 批量更新多个技能的配置
 * 每个 skillKey 对应的 updates 中可包含 enabled、apiKey、env
 */
export async function updateSkillConfigs(
  updates: Record<string, SkillConfigUpdates>,
): Promise<void> {
  const skillKeys = Object.keys(updates);
  if (skillKeys.length === 0) {
    return;
  }
  return withConfigLock(async () => {
    const config = await readConfig();
    applySkillConfigUpdates(
      config,
      skillKeys.map((skillKey) => ({ skillKey, ...updates[skillKey] })),
    );
    await writeConfig(config);
  });
}

/**
 * Built-in skills bundled with YuanX that should be pre-deployed to
 * ~/.openclaw/skills/ on first launch.  These come from the openclaw package's
 * extensions directory and are available in both dev and packaged builds.
 */
const BUILTIN_SKILLS = [] as const;

/**
 * Ensure built-in skills are deployed to ~/.openclaw/skills/<slug>/.
 * Skips any skill that already has a SKILL.md present (idempotent).
 * Runs at app startup; all errors are logged and swallowed so they never
 * block the normal startup flow.
 */
export async function ensureBuiltinSkillsInstalled(): Promise<void> {
  const skillsRoot = join(homedir(), '.openclaw', 'skills');

  for (const { slug, sourceExtension } of BUILTIN_SKILLS) {
    const targetDir = join(skillsRoot, slug);
    const targetManifest = join(targetDir, 'SKILL.md');

    if (existsSync(targetManifest)) {
      continue; // already installed
    }

    const openclawDir = getOpenClawDir();
    const sourceDir = join(
      openclawDir,
      'extensions',
      sourceExtension,
      'skills',
      slug,
    );

    if (!existsSync(join(sourceDir, 'SKILL.md'))) {
      logger.warn(`Built-in skill source not found, skipping: ${sourceDir}`);
      continue;
    }

    try {
      await mkdir(targetDir, { recursive: true });
      await cpAsyncSafe(sourceDir, targetDir);
      logger.info(`Installed built-in skill: ${slug} -> ${targetDir}`);
    } catch (error) {
      logger.warn(`Failed to install built-in skill ${slug}:`, error);
    }
  }
}

const PREINSTALLED_MANIFEST_NAME = 'preinstalled-manifest.json';
const PREINSTALLED_MARKER_NAME = '.yuanx-preinstalled.json';

async function readPreinstalledManifest(): Promise<PreinstalledSkillSpec[]> {
  const candidates = [
    join(getResourcesDir(), 'skills', PREINSTALLED_MANIFEST_NAME),
    join(app.getAppPath(), 'resources', 'skills', PREINSTALLED_MANIFEST_NAME),
  ];

  const manifestPath = candidates.find((p) => existsSync(p));
  if (!manifestPath) {
    return [];
  }

  try {
    const raw = await readFile(manifestPath, 'utf-8');
    const parsed = JSON.parse(raw) as PreinstalledManifest;
    if (!Array.isArray(parsed.skills)) {
      return [];
    }
    return parsed.skills.filter((s): s is PreinstalledSkillSpec =>
      Boolean(s?.slug),
    );
  } catch (error) {
    logger.warn('Failed to read preinstalled-skills manifest:', error);
    return [];
  }
}

function resolvePreinstalledSkillsSourceRoot(): string | null {
  const candidates = [
    join(getResourcesDir(), 'preinstalled-skills'),
    join(app.getAppPath(), 'build', 'preinstalled-skills'),
    join(__dirname, '../../build/preinstalled-skills'),
    join(app.getAppPath(), 'src', 'skills'),
  ];

  const root = candidates.find((dir) => existsSync(dir));
  if (!root) {
    logger.warn(
      'Preinstalled skills source root not found. ' +
        'Run "pnpm run bundle:preinstalled-skills" to generate build/preinstalled-skills/.',
    );
  }
  return root || null;
}

async function readPreinstalledLockVersions(
  sourceRoot: string,
): Promise<Map<string, string>> {
  const lockPath = join(sourceRoot, '.preinstalled-lock.json');
  if (!existsSync(lockPath)) {
    return new Map();
  }
  try {
    const raw = await readFile(lockPath, 'utf-8');
    const parsed = JSON.parse(raw) as PreinstalledLockFile;
    const versions = new Map<string, string>();
    for (const entry of parsed.skills || []) {
      const slug = entry.slug?.trim();
      const version = entry.version?.trim();
      if (slug && version) {
        versions.set(slug, version);
      }
    }
    return versions;
  } catch (error) {
    logger.warn('Failed to read preinstalled-skills lock file:', error);
    return new Map();
  }
}

async function tryReadMarker(
  markerPath: string,
): Promise<PreinstalledMarker | null> {
  if (!existsSync(markerPath)) {
    return null;
  }
  try {
    const raw = await readFile(markerPath, 'utf-8');
    const parsed = JSON.parse(raw) as PreinstalledMarker;
    if (!parsed?.slug || !parsed?.version) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Ensure third-party preinstalled skills (bundled in app resources) are
 * deployed to ~/.openclaw/skills/<slug>/ as full directories.
 *
 * Policy:
 * - If skill is missing locally, install it.
 * - If local skill exists without our marker, treat as user-managed and never overwrite.
 * - If marker exists with same version, skip.
 * - If marker exists with a different version, skip by default to avoid overwriting edits.
 */
export async function ensurePreinstalledSkillsInstalled(): Promise<void> {
  const skills = await readPreinstalledManifest();
  if (skills.length === 0) {
    return;
  }

  const sourceRoot = resolvePreinstalledSkillsSourceRoot();
  if (!sourceRoot) {
    logger.warn(
      'Preinstalled skills source root not found; skipping preinstall.',
    );
    return;
  }
  const lockVersions = await readPreinstalledLockVersions(sourceRoot);

  const targetRoot = join(homedir(), '.openclaw', 'skills');
  await mkdir(targetRoot, { recursive: true });
  const toEnable: string[] = [];

  for (const spec of skills) {
    const sourceDir = join(sourceRoot, spec.slug);
    const sourceManifest = join(sourceDir, 'SKILL.md');
    if (!existsSync(sourceManifest)) {
      logger.warn(
        `Preinstalled skill source missing SKILL.md, skipping: ${sourceDir}`,
      );
      continue;
    }

    const targetDir = join(targetRoot, spec.slug);
    const targetManifest = join(targetDir, 'SKILL.md');
    const markerPath = join(targetDir, PREINSTALLED_MARKER_NAME);
    const desiredVersion =
      lockVersions.get(spec.slug) ||
      (spec.version || 'unknown').trim() ||
      'unknown';
    const marker = await tryReadMarker(markerPath);

    if (existsSync(targetManifest)) {
      if (!marker) {
        logger.info(`Skipping user-managed skill: ${spec.slug}`);
        continue;
      }
      if (marker.version === desiredVersion) {
        continue;
      }
      logger.info(
        `Skipping preinstalled skill update for ${spec.slug} (local marker version=${marker.version}, desired=${desiredVersion})`,
      );
      continue;
    }

    try {
      await mkdir(targetDir, { recursive: true });
      await cpAsyncSafe(sourceDir, targetDir);
      const markerPayload: PreinstalledMarker = {
        source: 'yuanx-preinstalled',
        slug: spec.slug,
        version: desiredVersion,
        installedAt: new Date().toISOString(),
      };
      await writeFile(
        markerPath,
        `${JSON.stringify(markerPayload, null, 2)}\n`,
        'utf-8',
      );
      if (spec.autoEnable) {
        toEnable.push(spec.slug);
      }
      logger.info(`Installed preinstalled skill: ${spec.slug} -> ${targetDir}`);
    } catch (error) {
      logger.warn(`Failed to install preinstalled skill ${spec.slug}:`, error);
    }
  }

  if (toEnable.length > 0) {
    try {
      await setSkillsEnabled(toEnable, true);
    } catch (error) {
      logger.warn('Failed to auto-enable preinstalled skills:', error);
    }
  }
}

/**
 * 获取不允许的内置 OpenClaw 技能 slugs（除白名单外全部清理）
 */
function getDisallowedBundledOpenClawSkillSlugs(bundledSkillSlugs: string[]): string[] {
  return bundledSkillSlugs.filter((slug) => !BUNDLED_OPENCLAW_SKILL_ALLOWLIST.has(slug));
}

/**
 * 清理内置 OpenClaw 技能目录
 * 删除非白名单中的内置技能（如 bundled skills）
 * 仅保留 skill-creator 等白名单技能
 */
export async function trimBundledOpenClawSkills(
  options?: { bundledSkillsRoot?: string },
): Promise<{ removed: number; removedSlugs: string[]; kept: string[] }> {
  const bundledSkillsRoot =
    options?.bundledSkillsRoot || join(getOpenClawResolvedDir(), 'skills');
  if (!existsSync(bundledSkillsRoot)) {
    return { removed: 0, removedSlugs: [], kept: Array.from(BUNDLED_OPENCLAW_SKILL_ALLOWLIST) };
  }

  try {
    const entries = await readdir(bundledSkillsRoot, { withFileTypes: true });
    const disallowed = getDisallowedBundledOpenClawSkillSlugs(
      entries
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name),
    );

    let removed = 0;
    const removedSlugs: string[] = [];
    for (const slug of disallowed) {
      const skillDir = join(bundledSkillsRoot, slug);
      if (!existsSync(join(skillDir, 'SKILL.md'))) {
        continue;
      }
      await rm(skillDir, { recursive: true, force: true });
      removed += 1;
      removedSlugs.push(slug);
    }

    return { removed, removedSlugs, kept: Array.from(BUNDLED_OPENCLAW_SKILL_ALLOWLIST) };
  } catch (error) {
    logger.warn('Failed to trim bundled OpenClaw skills:', error);
    return { removed: 0, removedSlugs: [], kept: Array.from(BUNDLED_OPENCLAW_SKILL_ALLOWLIST) };
  }
}

/**
 * 清理内置 OpenClaw 技能及其配置
 * 同时移除技能目录和对应的配置条目
 */
export async function trimBundledOpenClawSkillsAndConfigs(
  options?: { bundledSkillsRoot?: string },
): Promise<{
  removed: number;
  removedSlugs: string[];
  removedConfigs: number;
  kept: string[];
}> {
  const trimResult = await trimBundledOpenClawSkills(options);
  const removeResult =
    trimResult.removedSlugs.length > 0
      ? await removeSkillConfigs(trimResult.removedSlugs)
      : { success: true, removed: 0 };

  if (!removeResult.success) {
    logger.warn(
      `Failed to prune stale bundled skill configs: ${removeResult.error || 'unknown error'}`,
    );
  }

  return {
    ...trimResult,
    removedConfigs: removeResult.removed,
  };
}
