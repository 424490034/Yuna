import crypto from 'node:crypto';
import {
  SKILL_INTEGRITY_LOCK_VERSION,
  SRI_ALGORITHM_PREFIX,
  computeSriHash,
  computeDirectorySri,
  isSriFormat,
  verifySkillIntegrity,
  parseSkillIntegrityLock,
  serializeSkillIntegrityLock,
  upsertSkillIntegrityEntry,
} from '../skillIntegrityCore';

/** 独立实现：与核心同算法的 SRI 计算（校验核心不自洽） */
function referenceSri(content: string | Buffer): string {
  return `${SRI_ALGORITHM_PREFIX}${crypto.createHash('sha512').update(content).digest('base64')}`;
}

describe('skillIntegrityCore', () => {
  describe('computeSriHash', () => {
    it('输出 sha512-<base64> 且与参照实现一致', () => {
      const sri = computeSriHash('skill body');
      expect(sri.startsWith(SRI_ALGORITHM_PREFIX)).toBe(true);
      expect(sri).toBe(referenceSri('skill body'));
    });

    it('内容不同 → 哈希不同；内容相同 → 哈希相同（含 Buffer 入参）', () => {
      expect(computeSriHash('a')).not.toBe(computeSriHash('b'));
      expect(computeSriHash('a')).toBe(computeSriHash(Buffer.from('a', 'utf8')));
    });

    it('可注入摘要实现', () => {
      const digest = jest.fn(() => Buffer.alloc(64, 1));
      expect(computeSriHash('x', digest)).toBe(`${SRI_ALGORITHM_PREFIX}${Buffer.alloc(64, 1).toString('base64')}`);
      expect(digest).toHaveBeenCalledWith('sha512', 'x');
    });
  });

  describe('isSriFormat', () => {
    it('接受合法 SRI', () => {
      expect(isSriFormat(referenceSri('x'))).toBe(true);
    });

    it('拒绝空值/异算法/非 base64/长度非 4 倍数', () => {
      expect(isSriFormat(null)).toBe(false);
      expect(isSriFormat(undefined)).toBe(false);
      expect(isSriFormat('')).toBe(false);
      expect(isSriFormat('sha256-abc')).toBe(false);
      expect(isSriFormat(`${SRI_ALGORITHM_PREFIX}***`)).toBe(false);
      expect(isSriFormat(`${SRI_ALGORITHM_PREFIX}abc`)).toBe(false);
    });
  });

  describe('verifySkillIntegrity', () => {
    it('一致 → ok', () => {
      const content = 'skill body';
      expect(verifySkillIntegrity(referenceSri(content), content)).toEqual({
        status: 'ok',
        expected: referenceSri(content),
        actual: referenceSri(content),
      });
    });

    it('内容被改动 → mismatch（防篡改核心断言）', () => {
      const verdict = verifySkillIntegrity(referenceSri('original'), 'tampered');
      expect(verdict.status).toBe('mismatch');
      expect(verdict.actual).toBe(referenceSri('tampered'));
    });

    it('无锁定值 → missing；锁定值格式非法 → invalid', () => {
      expect(verifySkillIntegrity(undefined, 'x').status).toBe('missing');
      expect(verifySkillIntegrity('', 'x').status).toBe('missing');
      expect(verifySkillIntegrity('sha256-abc', 'x').status).toBe('invalid');
    });
  });

  describe('computeDirectorySri', () => {
    it('与文件遍历顺序无关（排序后摘要）', () => {
      const a = computeDirectorySri([
        { relPath: 'SKILL.md', content: 'A' },
        { relPath: 'scripts/run.sh', content: 'B' },
      ]);
      const b = computeDirectorySri([
        { relPath: 'scripts/run.sh', content: 'B' },
        { relPath: 'SKILL.md', content: 'A' },
      ]);
      expect(a).toBe(b);
      expect(isSriFormat(a)).toBe(true);
    });

    it('内容或文件集合变化 → 哈希变化', () => {
      const base = computeDirectorySri([{ relPath: 'SKILL.md', content: 'A' }]);
      expect(computeDirectorySri([{ relPath: 'SKILL.md', content: 'A2' }])).not.toBe(base);
      expect(
        computeDirectorySri([
          { relPath: 'SKILL.md', content: 'A' },
          { relPath: 'extra.md', content: '' },
        ]),
      ).not.toBe(base);
    });

    it('路径与内容边界歧义不产生拼接碰撞', () => {
      const left = computeDirectorySri([{ relPath: 'a', content: 'bc' }]);
      const right = computeDirectorySri([{ relPath: 'ab', content: 'c' }]);
      expect(left).not.toBe(right);
    });

    it('空目录返回合法 SRI', () => {
      expect(isSriFormat(computeDirectorySri([]))).toBe(true);
    });

    it('可注入摘要实现', () => {
      const digest = jest.fn(() => Buffer.alloc(64, 2));
      const sri = computeDirectorySri([{ relPath: 'a', content: 'b' }], digest);
      expect(sri).toBe(`${SRI_ALGORITHM_PREFIX}${Buffer.alloc(64, 2).toString('base64')}`);
      expect(digest).toHaveBeenCalledTimes(1);
    });
  });

  describe('lockfile 读写', () => {
    it('序列化后按键排序，解析回等价结构', () => {
      const lock = upsertSkillIntegrityEntry(
        upsertSkillIntegrityEntry(
          { version: SKILL_INTEGRITY_LOCK_VERSION, skills: {} },
          'zeta',
          referenceSri('z'),
        ),
        'alpha',
        referenceSri('a'),
      );
      const text = serializeSkillIntegrityLock(lock);
      expect(text.indexOf('"alpha"')).toBeLessThan(text.indexOf('"zeta"'));
      expect(parseSkillIntegrityLock(text)).toEqual(lock);
    });

    it('upsert 不改动入参 lock', () => {
      const base = { version: SKILL_INTEGRITY_LOCK_VERSION, skills: {} };
      upsertSkillIntegrityEntry(base, 'x', referenceSri('x'));
      expect(base.skills).toEqual({});
    });

    it('缺失/非法文本回退为空 lock', () => {
      const empty = { version: SKILL_INTEGRITY_LOCK_VERSION, skills: {} };
      expect(parseSkillIntegrityLock(null)).toEqual(empty);
      expect(parseSkillIntegrityLock('not json')).toEqual(empty);
      expect(parseSkillIntegrityLock('[1,2]')).toEqual(empty);
      expect(parseSkillIntegrityLock('{"version":99,"skills":{}}')).toEqual(empty);
    });

    it('解析时丢弃非法 integrity 条目', () => {
      const text = JSON.stringify({
        version: SKILL_INTEGRITY_LOCK_VERSION,
        skills: { good: { integrity: referenceSri('g') }, bad: { integrity: 'oops' } },
      });
      expect(parseSkillIntegrityLock(text)).toEqual({
        version: SKILL_INTEGRITY_LOCK_VERSION,
        skills: { good: { integrity: referenceSri('g') } },
      });
    });
  });
});
