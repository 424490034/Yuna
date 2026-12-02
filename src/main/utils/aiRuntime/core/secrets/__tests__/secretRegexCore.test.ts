/**
 * 密钥正则编译核心测试 — v/unicodeSets 优先与安全回退
 */

import {
  compileSecretRegex,
  detectUnicodeSetsSupport,
  secretRegexReplacement,
  secretRegexSignature,
} from '../secretRegexCore';

describe('compileSecretRegex', () => {
  it('默认包含全局标记，并按运行时能力选择 unicodeSets', () => {
    const compiled = compileSecretRegex({ pattern: 'token=[a-z]+' });
    expect(compiled).not.toBeNull();
    expect(compiled?.regex.flags).toContain('g');
    expect(compiled?.unicodeSets).toBe(detectUnicodeSetsSupport());
  });

  it('模拟不支持 v 时回退到 u', () => {
    const compiled = compileSecretRegex(
      { pattern: 'token=[a-z]+', flags: 'v' },
      { supportsUnicodeSets: false },
    );
    expect(compiled).not.toBeNull();
    expect(compiled?.unicodeSets).toBe(false);
    expect(compiled?.regex.flags).toContain('u');
    expect(compiled?.regex.flags).not.toContain('v');
  });

  it('显式 u 时保持 u 语义', () => {
    const compiled = compileSecretRegex({ pattern: '\\p{Letter}+', flags: 'u' });
    expect(compiled).not.toBeNull();
    expect(compiled?.unicodeSets).toBe(false);
    expect(compiled?.regex.flags).toContain('u');
  });

  it('非法正则返回 null', () => {
    expect(compileSecretRegex({ pattern: '([' })).toBeNull();
    expect(compileSecretRegex({ pattern: '' })).toBeNull();
  });
});

describe('secretRegexReplacement', () => {
  it('replace 模式生成不可逆标记', () => {
    expect(secretRegexReplacement({ pattern: 'x', mode: 'replace' }, 'Acme Token')).toBe(
      '[REDACTED:acme-token]',
    );
  });

  it('obfuscate 模式生成占位，显式替换优先', () => {
    expect(secretRegexReplacement({ pattern: 'x' }, 'acme-token')).toBe('<secret:acme-token>');
    expect(
      secretRegexReplacement({ pattern: 'x', replacement: '<hidden>' }, 'acme-token'),
    ).toBe('<hidden>');
  });
});

describe('secretRegexSignature', () => {
  it('同规则签名稳定，不同规则签名不同', () => {
    const a = secretRegexSignature({ pattern: 'a+', flags: 'v' });
    const b = secretRegexSignature({ pattern: 'a+', flags: 'v' });
    const c = secretRegexSignature({ pattern: 'a+', flags: 'u' });
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });
});
