/**
 * skillIntegrityCore — 技能包 SRI 校验 + integrity lockfile 纯核心
 * 语义：技能目录/描述符在加载（安装-复制、目录对账）前按内容哈希校验，
 * 哈希采用 SRI 形式（`sha512-<base64>`）并记录在 lockfile 中；内容与锁定值
 * 不一致即判定被篡改，由调用方决定拒绝加载或重装。
 * 纯逻辑无 IO / 无文件系统依赖：内容由调用方读入，便于单测。
 */

import crypto from 'node:crypto';

/** lockfile 结构版本（结构变更时递增使旧文件失效） */
export const SKILL_INTEGRITY_LOCK_VERSION = 1;

/** SRI 算法前缀（与 Web Subresource Integrity 一致） */
export const SRI_ALGORITHM_PREFIX = 'sha512-';

/** lockfile 中单条技能记录 */
export interface SkillIntegrityLockEntry {
  /** 技能目录/描述符内容 SRI（`sha512-<base64>`） */
  integrity: string;
}

/** 技能 integrity lockfile（技能名 → 记录） */
export interface SkillIntegrityLock {
  version: number;
  skills: Record<string, SkillIntegrityLockEntry>;
}

/** 校验结果：ok=一致；mismatch=内容被改动；missing=无锁定值；invalid=锁定值格式非法 */
export type SkillIntegrityVerdict =
  | { status: 'ok'; expected: string; actual: string }
  | { status: 'mismatch'; expected: string; actual: string }
  | { status: 'missing'; actual: string }
  | { status: 'invalid'; expected: string; actual: string };

/** 计算内容 SRI（`sha512-<base64>`）；支持注入摘要实现便于测试 */
export function computeSriHash(
  content: string | Buffer,
  digest?: (algorithm: string, data: string | Buffer) => Buffer,
): string {
  const hash = digest
    ? digest('sha512', content)
    : crypto.createHash('sha512').update(content).digest();
  return `${SRI_ALGORITHM_PREFIX}${hash.toString('base64')}`;
}

/** 判断字符串是否为合法 SRI（`sha512-<base64>`） */
export function isSriFormat(value: string | null | undefined): boolean {
  if (!value || !value.startsWith(SRI_ALGORITHM_PREFIX)) {
    return false;
  }
  const encoded = value.slice(SRI_ALGORITHM_PREFIX.length);
  // info base64 字符集校验 + 长度校验（sha512 → 64 字节 → base64 88 字符含填充）
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) {
    return false;
  }
  return encoded.length > 0 && encoded.length % 4 === 0;
}

/**
 * 按锁定值校验内容 SRI。
 * 未提供锁定值 → missing（调用方决定首次安装语义）；锁定值格式非法 → invalid。
 */
export function verifySkillIntegrity(
  expectedSri: string | null | undefined,
  content: string | Buffer,
  digest?: (algorithm: string, data: string | Buffer) => Buffer,
): SkillIntegrityVerdict {
  const actual = computeSriHash(content, digest);
  if (expectedSri == null || expectedSri === '') {
    return { status: 'missing', actual };
  }
  if (!isSriFormat(expectedSri)) {
    return { status: 'invalid', expected: expectedSri, actual };
  }
  return expectedSri === actual
    ? { status: 'ok', expected: expectedSri, actual }
    : { status: 'mismatch', expected: expectedSri, actual };
}

/** 目录条目（相对路径 + 内容） */
export interface SkillDirectoryEntry {
  /** 相对技能目录的 POSIX 相对路径 */
  relPath: string;
  /** 文件内容 */
  content: string | Buffer;
}

/**
 * 计算整目录 SRI：先按相对路径字典序排序再逐个喂入摘要，
 * 使结果与文件系统遍历顺序无关（跨平台/跨文件系统稳定）。
 */
export function computeDirectorySri(
  entries: readonly SkillDirectoryEntry[],
  digest?: (algorithm: string, data: string | Buffer) => Buffer,
): string {
  const sorted = [...entries].sort((a, b) => a.relPath.localeCompare(b.relPath));
  // info 相对路径与内容以 NUL 分隔拼接，消除「路径+内容」边界歧义（防拼接碰撞）
  const parts: Buffer[] = [];
  for (const entry of sorted) {
    parts.push(
      Buffer.from(entry.relPath.replace(/\\/g, '/'), 'utf8'),
      Buffer.from([0]),
      Buffer.isBuffer(entry.content) ? entry.content : Buffer.from(entry.content, 'utf8'),
      Buffer.from([0]),
    );
  }
  // info 先拼成单块再摘要：注入摘要实现与内置实现走同一条语义路径
  const combined = Buffer.concat(parts);
  if (digest) {
    return `${SRI_ALGORITHM_PREFIX}${digest('sha512', combined).toString('base64')}`;
  }
  return computeSriHash(combined);
}

/** 解析 lockfile 文本：非法/缺失一律回退为空 lock（含版本归一） */
export function parseSkillIntegrityLock(raw: string | null | undefined): SkillIntegrityLock {
  if (!raw) {
    return { version: SKILL_INTEGRITY_LOCK_VERSION, skills: {} };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { version: SKILL_INTEGRITY_LOCK_VERSION, skills: {} };
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { version: SKILL_INTEGRITY_LOCK_VERSION, skills: {} };
  }
  const payload = parsed as Partial<SkillIntegrityLock>;
  if (payload.version !== SKILL_INTEGRITY_LOCK_VERSION) {
    return { version: SKILL_INTEGRITY_LOCK_VERSION, skills: {} };
  }
  const skills: Record<string, SkillIntegrityLockEntry> = {};
  const source = payload.skills;
  if (source && typeof source === 'object' && !Array.isArray(source)) {
    for (const [name, entry] of Object.entries(source)) {
      if (!name) continue;
      const integrity = (entry as Partial<SkillIntegrityLockEntry> | null)?.integrity;
      if (typeof integrity !== 'string' || !isSriFormat(integrity)) continue;
      skills[name] = { integrity };
    }
  }
  return { version: SKILL_INTEGRITY_LOCK_VERSION, skills };
}

/** 序列化 lockfile（技能名按键排序 + 2 空格缩进，保证 diff 稳定） */
export function serializeSkillIntegrityLock(lock: SkillIntegrityLock): string {
  const skills: Record<string, SkillIntegrityLockEntry> = {};
  for (const name of Object.keys(lock.skills).sort()) {
    skills[name] = { integrity: lock.skills[name]!.integrity };
  }
  return `${JSON.stringify({ version: SKILL_INTEGRITY_LOCK_VERSION, skills }, null, 2)}\n`;
}

/** 写入/更新一条锁定记录（返回新 lock，不改动入参） */
export function upsertSkillIntegrityEntry(
  lock: SkillIntegrityLock,
  name: string,
  integrity: string,
): SkillIntegrityLock {
  return {
    version: SKILL_INTEGRITY_LOCK_VERSION,
    skills: { ...lock.skills, [name]: { integrity } },
  };
}
