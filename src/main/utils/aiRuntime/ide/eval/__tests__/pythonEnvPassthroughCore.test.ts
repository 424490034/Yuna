import {
  envPassthroughKey,
  filterEnv,
  filterSensitiveEnv,
  isSensitiveEnvKey,
} from '../pythonEnvPassthroughCore';

describe('pythonEnvPassthroughCore', () => {
  it('默认仅放行安全基础变量与默认前缀', () => {
    // 混合安全与敏感的原始环境
    const env = {
      PATH: '/usr/bin',
      HOME: '/home/user',
      LC_ALL: 'C.UTF-8',
      XDG_CACHE_HOME: '/cache',
      CUSTOM_APP_FLAG: '1',
      OPENAI_API_KEY: 'sk-openai',
      ANTHROPIC_API_KEY: 'sk-anthropic',
    };

    // 过滤后的环境
    const filtered = filterEnv(env);

    expect(filtered.PATH).toBe('/usr/bin');
    expect(filtered.HOME).toBe('/home/user');
    expect(filtered.LC_ALL).toBe('C.UTF-8');
    expect(filtered.XDG_CACHE_HOME).toBe('/cache');
    expect(filtered.CUSTOM_APP_FLAG).toBeUndefined();
    expect(filtered.OPENAI_API_KEY).toBeUndefined();
    expect(filtered.ANTHROPIC_API_KEY).toBeUndefined();
  });

  it('按名字与前缀透传，但敏感密钥恒阻断', () => {
    // 含敏感与非敏感透传目标的环境
    const env = {
      ST_AGENT: 'enabled',
      ATRIUM_SAFE: 'ok',
      ATRIUM_TOKEN: 'secret-token',
      MY_SECRET: 'hidden',
      GITHUB_TOKEN: 'gh-token',
      API_KEY: 'api-key',
      apiKey: 'camel-key',
      PASSWORD: 'pass',
    };

    // 显式透传白名单，包含会被阻断的敏感项
    const filtered = filterEnv(env, {
      names: ['ST_AGENT', 'MY_SECRET', 'API_KEY', 'apiKey'],
      prefixes: ['ATRIUM_', '  '],
    });

    expect(filtered.ST_AGENT).toBe('enabled');
    expect(filtered.ATRIUM_SAFE).toBe('ok');
    expect(filtered.ATRIUM_TOKEN).toBeUndefined();
    expect(filtered.MY_SECRET).toBeUndefined();
    expect(filtered.GITHUB_TOKEN).toBeUndefined();
    expect(filtered.API_KEY).toBeUndefined();
    expect(filtered.apiKey).toBeUndefined();
    expect(filtered.PASSWORD).toBeUndefined();
  });

  it('显式注入仅阻断敏感键并保留其余变量', () => {
    // 显式注入的环境
    const filtered = filterSensitiveEnv({
      PY_EVAL_MARKER: 'yes',
      ZHIPU_API_KEY: 'secret',
      AZURE_TOKEN: 'token',
    });

    expect(filtered.PY_EVAL_MARKER).toBe('yes');
    expect(filtered.ZHIPU_API_KEY).toBeUndefined();
    expect(filtered.AZURE_TOKEN).toBeUndefined();
  });

  it('敏感键判定覆盖精确名与通用模式', () => {
    expect(isSensitiveEnvKey('OPENAI_API_KEY')).toBe(true);
    expect(isSensitiveEnvKey('api_key')).toBe(true);
    expect(isSensitiveEnvKey('apiKey')).toBe(true);
    expect(isSensitiveEnvKey('MY_SECRET')).toBe(true);
    expect(isSensitiveEnvKey('GITHUB_TOKEN')).toBe(true);
    expect(isSensitiveEnvKey('USER_PASSWORD')).toBe(true);
    expect(isSensitiveEnvKey('PATH')).toBe(false);
    expect(isSensitiveEnvKey('TOKENIZERS_PARALLELISM')).toBe(false);
  });

  it('透传摘要随白名单变化且同配置稳定', () => {
    // 用于摘要的基础环境
    const env = { PATH: '/usr/bin', ST_AGENT: 'on', ATRIUM_KEY: 'k' };
    // 第一组白名单
    const first = { names: ['ST_AGENT'], prefixes: ['ATRIUM_'] };
    // 第二组白名单
    const second = { names: ['ST_AGENT'] };

    const firstKey = envPassthroughKey(first, env);
    expect(envPassthroughKey(first, env)).toBe(firstKey);
    expect(envPassthroughKey(second, env)).not.toBe(firstKey);
  });
});
