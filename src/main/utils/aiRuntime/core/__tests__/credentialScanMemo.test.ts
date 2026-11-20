/**
 * credentialPatternsCore 扫描性能路径测试 — 前缀门短路、跨请求记忆化、批量复用与容量有界
 */
import {
  CREDENTIAL_SCAN_MEMO_MAX_ENTRIES,
  credentialScanMemoStats,
  findCredentials,
  findCredentialsBatch,
  redactCredentials,
  redactCredentialsBatch,
  resetCredentialScanMemo,
} from '../credentialPatternsCore';

/** 构造 GitHub token 样本 */
function githubToken(): string {
  return `ghp_${'a'.repeat(30)}`;
}

describe('凭据扫描前缀门', () => {
  beforeEach(() => {
    resetCredentialScanMemo();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('无任何字面前缀的大文本只运行一次合并前缀探测', () => {
    const clean = 'const value = compute(input);\n'.repeat(20_000);
    const execSpy = jest.spyOn(RegExp.prototype, 'exec');
    const hits = findCredentials(clean);
    const execCalls = execSpy.mock.calls.length;
    execSpy.mockRestore();
    expect(hits).toEqual([]);
    // info 合并前缀探测经 RegExp#test 触发一次 exec；逐条形态正则一次都未运行
    expect(execCalls).toBeLessThanOrEqual(1);
  });

  it('含前缀的文本仍按正则精确命中', () => {
    const hits = findCredentials(`token ${githubToken()}`);
    expect(hits).toHaveLength(1);
    expect(hits[0]?.name).toBe('GitHubToken');
  });
});

describe('凭据扫描记忆化', () => {
  beforeEach(() => {
    resetCredentialScanMemo();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('同一文本第二次扫描不再执行正则且结果引用一致', () => {
    const text = `token ${githubToken()}`;
    const first = findCredentials(text);
    const execSpy = jest.spyOn(RegExp.prototype, 'exec');
    const second = findCredentials(text);
    const execCalls = execSpy.mock.calls.length;
    execSpy.mockRestore();
    expect(second).toBe(first);
    expect(execCalls).toBe(0);
  });

  it('批量扫描重复文本只计算一次', () => {
    const text = `token ${githubToken()}`;
    findCredentials(text);
    const execSpy = jest.spyOn(RegExp.prototype, 'exec');
    const batch = findCredentialsBatch([text, text, text]);
    const execCalls = execSpy.mock.calls.length;
    execSpy.mockRestore();
    expect(batch).toHaveLength(3);
    expect(batch.every((hits) => hits.length === 1)).toBe(true);
    expect(execCalls).toBe(0);
  });

  it('批量脱敏结果与逐条脱敏一致', () => {
    const token = githubToken();
    const texts = [`a ${token}`, 'clean text', `b ${token}`];
    resetCredentialScanMemo();
    const batch = redactCredentialsBatch(texts);
    resetCredentialScanMemo();
    const individual = texts.map((text) => redactCredentials(text));
    expect(batch).toEqual(individual);
    expect(batch[0]?.text).not.toContain(token);
  });

  it('记忆化条目数有界，超出上限淘汰最旧项', () => {
    for (let index = 0; index < CREDENTIAL_SCAN_MEMO_MAX_ENTRIES + 50; index += 1) {
      findCredentials(`clean-${index}`);
    }
    expect(credentialScanMemoStats().entries).toBeLessThanOrEqual(
      CREDENTIAL_SCAN_MEMO_MAX_ENTRIES,
    );
  });
});
