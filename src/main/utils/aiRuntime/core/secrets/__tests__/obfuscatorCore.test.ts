/**
 * 密钥脱敏器测试（W1.5）
 *
 * 覆盖：双模式、HMAC 占位跨实例稳定、入站只还原本实例生成的占位。
 */
import {
  createSecretObfuscator,
  resolveSecretTransformSetting,
  SECRET_TRANSFORM_ENV,
} from '../obfuscatorCore';

/** 固定测试密钥 */
const KEY = 'a'.repeat(64);
/** 测试密钥值 */
const SECRET = 'sk-test-1234567890';

describe('obfuscatorCore', () => {
  it('obfuscate 模式生成稳定占位并可还原', () => {
    const obfuscator = createSecretObfuscator({
      mode: 'obfuscate',
      key: KEY,
      secrets: [{ name: 'api-key', value: SECRET }],
    });
    const outbound = obfuscator.transform(`调用 ${SECRET} 完成`);
    expect(outbound).toContain('<secret:api-key:');
    expect(outbound).not.toContain(SECRET);
    expect(obfuscator.restore(outbound)).toBe(`调用 ${SECRET} 完成`);
  });

  it('同一密钥下占位跨实例稳定，不同密钥不同', () => {
    const build = (key: string) =>
      createSecretObfuscator({
        mode: 'obfuscate',
        key,
        secrets: [{ name: 'api-key', value: SECRET }],
      }).transform(SECRET);
    expect(build(KEY)).toBe(build(KEY));
    expect(build(KEY)).not.toBe(build('b'.repeat(64)));
  });

  it('replace 模式不可逆且不生成占位', () => {
    const obfuscator = createSecretObfuscator({
      mode: 'replace',
      key: KEY,
      secrets: [{ name: 'api-key', value: SECRET }],
    });
    const outbound = obfuscator.transform(`值 ${SECRET}`);
    expect(outbound).toBe('值 [REDACTED:api-key]');
    expect(obfuscator.restore(outbound)).toBe(outbound);
    expect(obfuscator.placeholders).toEqual([]);
  });

  it('只还原本实例生成的占位：伪造/用户原文保持原样', () => {
    const obfuscator = createSecretObfuscator({
      mode: 'obfuscate',
      key: KEY,
      secrets: [{ name: 'api-key', value: SECRET }],
    });
    const userText = '用户输入 <secret:api-key:deadbeefdeadbeef> 与 sk-user-own-value';
    expect(obfuscator.restore(userText)).toBe(userText);
  });

  it('短值不脱敏，避免误伤普通文本', () => {
    const obfuscator = createSecretObfuscator({
      mode: 'obfuscate',
      key: KEY,
      secrets: [{ name: 'api-key', value: 'short' }],
    });
    expect(obfuscator.transform('short')).toBe('short');
    expect(obfuscator.placeholders).toEqual([]);
  });

  it('开关解析：非法值按关闭处理', () => {
    expect(resolveSecretTransformSetting({} as NodeJS.ProcessEnv)).toBe('off');
    expect(
      resolveSecretTransformSetting({ [SECRET_TRANSFORM_ENV]: 'replace' } as NodeJS.ProcessEnv),
    ).toBe('replace');
    expect(
      resolveSecretTransformSetting({ [SECRET_TRANSFORM_ENV]: 'weird' } as NodeJS.ProcessEnv),
    ).toBe('off');
  });

  it('env / DSN / 多 provider 条目一并脱敏且可还原', () => {
    const envValue = 'env-credential-123456';
    const dsnRaw = 'S3cret%40Passw0rdX';
    const dsnDecoded = 'S3cret@Passw0rdX';
    const providerKey = 'sk-provider-abcdefghijklmnop';
    const obfuscator = createSecretObfuscator({
      mode: 'obfuscate',
      key: KEY,
      secrets: [
        { name: 'env-secret', value: envValue },
        { name: 'env-secret', value: dsnRaw },
        { name: 'env-secret', value: dsnDecoded },
        { name: 'provider-secret', value: providerKey },
      ],
    });
    const source = `env=${envValue} dsn=${dsnRaw} decoded=${dsnDecoded} provider=${providerKey}`;
    const outbound = obfuscator.transform(source);
    expect(outbound).not.toContain(envValue);
    expect(outbound).not.toContain(dsnRaw);
    expect(outbound).not.toContain(dsnDecoded);
    expect(outbound).not.toContain(providerKey);
    expect(obfuscator.restore(outbound)).toBe(source);
  });

  it('半截前缀：开启后绕过长度门槛脱敏，且不可还原', () => {
    const obfuscator = createSecretObfuscator({
      mode: 'obfuscate',
      key: KEY,
      secrets: [{ name: 'api-key', value: SECRET }],
      redactPrefixes: true,
    });
    const partial = 'sk-abc';
    const outbound = obfuscator.transform(`prefix ${partial} tail`);
    expect(outbound).not.toContain(partial);
    expect(outbound).toContain('<secret:credential-prefix>');
    expect(obfuscator.restore(outbound)).toBe(outbound);
  });

  it('半截前缀与完整值并存时，完整值占位保持可还原', () => {
    const obfuscator = createSecretObfuscator({
      mode: 'obfuscate',
      key: KEY,
      secrets: [{ name: 'api-key', value: SECRET }],
      redactPrefixes: true,
    });
    const outbound = obfuscator.transform(`${SECRET} plus sk-abc`);
    expect(outbound).toContain('<secret:api-key:');
    expect(outbound).not.toContain('sk-abc');
    expect(obfuscator.restore(outbound)).toBe(
      `${SECRET} plus <secret:credential-prefix>`,
    );
  });

  it('半截前缀默认关闭，保持既有文本不变', () => {
    const obfuscator = createSecretObfuscator({
      mode: 'obfuscate',
      key: KEY,
      secrets: [{ name: 'api-key', value: SECRET }],
    });
    expect(obfuscator.transform('prefix sk-abc tail')).toBe('prefix sk-abc tail');
  });

  it('入站还原只认本实例生成的占位：伪造/静态/半截占位原样', () => {
    const obfuscator = createSecretObfuscator({
      mode: 'obfuscate',
      key: KEY,
      secrets: [{ name: 'api-key', value: SECRET }],
      redactPrefixes: true,
    });
    const forged = [
      '<secret:api-key:deadbeefdeadbeef>',
      '<secret:api-key>',
      '<secret:credential-prefix>',
    ].join(' ');
    expect(obfuscator.restore(forged)).toBe(forged);
  });

  it('设置域隐藏密钥开关：开启即启用占位脱敏，环境变量优先', () => {
    const emptyEnv = {} as NodeJS.ProcessEnv;
    expect(resolveSecretTransformSetting(emptyEnv, { hideSecrets: false })).toBe('off');
    expect(resolveSecretTransformSetting(emptyEnv, { hideSecrets: true })).toBe('obfuscate');
    expect(resolveSecretTransformSetting(emptyEnv)).toBe('off');
    expect(
      resolveSecretTransformSetting(
        { [SECRET_TRANSFORM_ENV]: 'replace' } as NodeJS.ProcessEnv,
        { hideSecrets: true },
      ),
    ).toBe('replace');
  });
});
