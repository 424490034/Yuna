/**
 * 安全与合规内核单测（P-3）：凭据识别 / 外发准入 / SARIF / 预检 / 来源标记 / 导出脱敏
 */
import { findCredentials, redactCredentials } from '../credentialPatternsCore';
import { guardOutbound } from '../outboundGuardCore';
import { exportFindingsToSarif, isSarifDocumentValid, toSarifLevel } from '../sarifCore';
import {
  createCommitMessageCheck,
  createForbiddenPathCheck,
  createSecretScanCheck,
  runPreflight,
} from '../preflightGuardCore';
import {
  canonicalJson,
  createCredentialAffinity,
  createSecurityProvenance,
  createWorkflowFingerprint,
  redactPrivateMetadata,
  sha256Hex,
} from '../provenanceCore';
import { anonymizeExport } from '../exportAnonymizeCore';

describe('凭据识别', () => {
  it('识别常见厂商形态', () => {
    const text = [
      'ghp_' + 'a'.repeat(36),
      'AKIA' + 'B'.repeat(16),
      'sk_live_' + 'c'.repeat(24),
      'eyJ' + 'd'.repeat(12) + '.eyJ' + 'e'.repeat(12) + '.' + 'f'.repeat(12),
    ].join(' ');
    const names = [...new Set(findCredentials(text).map((hit) => hit.name))];
    expect(names).toContain('GitHubToken');
    expect(names).toContain('AWSAccessKey');
    expect(names).toContain('StripeKey');
    expect(names).toContain('JWT');
  });

  it('不误伤普通标识符', () => {
    expect(findCredentials('const token_expiry_seconds = 3600;')).toEqual([]);
    expect(findCredentials('apiKeyPlaceholder')).toEqual([]);
  });

  it('脱敏替换为占位且保留长度无关的结构', () => {
    const text = 'key=' + 'sk-' + 'x'.repeat(40) + ' end';
    const result = redactCredentials(text);
    expect(result.hits).toBeGreaterThan(0);
    expect(result.text).not.toContain('x'.repeat(40));
    expect(result.text).toContain('end');
  });

  it('私钥块整段脱敏', () => {
    const text = '-----BEGIN RSA PRIVATE KEY-----\nMIIE\n-----END RSA PRIVATE KEY-----';
    const result = redactCredentials(text);
    expect(result.hits).toBe(1);
    expect(result.text).toBe('***');
  });
});

describe('外发准入', () => {
  const secret = 'sk-' + 'z'.repeat(40);

  it('无敏感内容放行', () => {
    const result = guardOutbound({ text: 'hello', channel: 'provider' });
    expect(result.decision).toBe('allow');
    expect(result.text).toBe('hello');
  });

  it('模型通道命中即阻断且不外发原文', () => {
    const result = guardOutbound({ text: `key ${secret}`, channel: 'provider' });
    expect(result.decision).toBe('block');
    expect(result.text).toBe('');
    expect(result.hitNames.length).toBeGreaterThan(0);
  });

  it('导出通道命中则脱敏放行', () => {
    const result = guardOutbound({ text: `key ${secret}`, channel: 'export' });
    expect(result.decision).toBe('redact');
    expect(result.text).not.toContain(secret);
    expect(result.text).toContain('***');
  });

  it('策略可覆盖默认处置', () => {
    const result = guardOutbound({ text: `key ${secret}`, channel: 'provider', policy: { defaultAction: 'redact' } });
    expect(result.decision).toBe('redact');
  });
});

describe('SARIF 导出', () => {
  const bundle = {
    scan: { producer: { name: 'Native Security', version: '1.0.0' }, target: { repositoryRoot: 'D:/repo' } },
    findings: [
      {
        id: 'f1',
        ruleId: 'SEC001',
        title: '硬编码凭据',
        summary: '发现疑似凭据',
        severity: { level: 'high' as const, score: 8.1 },
        locations: [{ path: 'src/a.ts', startLine: 3, endLine: 3, startColumn: 1, endColumn: 20 }],
        fingerprint: 'fp1',
        category: 'secret',
      },
      {
        id: 'f2',
        ruleId: 'SEC001',
        title: '硬编码凭据',
        summary: '重复规则',
        severity: { level: 'low' as const },
        locations: [{ path: 'src/b.ts', startLine: 1 }],
        fingerprint: 'fp2',
      },
    ],
  };

  it('严重级映射', () => {
    expect(toSarifLevel('critical')).toBe('error');
    expect(toSarifLevel('medium')).toBe('warning');
    expect(toSarifLevel('low')).toBe('note');
    expect(toSarifLevel('info')).toBe('none');
  });

  it('导出结构合法且规则去重', () => {
    const doc = exportFindingsToSarif(bundle);
    expect(isSarifDocumentValid(doc)).toBe(true);
    const run = (doc.runs as Array<Record<string, unknown>>)[0];
    const driver = (run.tool as { driver: { rules: unknown[] } }).driver;
    expect(driver.rules).toHaveLength(1);
    expect(run.results).toHaveLength(2);
    expect(run.originalUriBaseIds).toBeDefined();
  });

  it('非法文档被判不合法', () => {
    expect(isSarifDocumentValid({ version: '2.0.0', runs: [] })).toBe(false);
    expect(isSarifDocumentValid(null)).toBe(false);
  });
});

describe('提交前预检', () => {
  it('凭据扫描必需项失败即阻断', async () => {
    const report = await runPreflight([
      createSecretScanCheck({ files: [{ path: 'a.ts', content: 'sk-' + 'q'.repeat(40) }] }),
    ]);
    expect(report.ok).toBe(false);
    expect(report.blocked[0]).toContain('a.ts');
  });

  it('禁止路径命中即阻断', async () => {
    const report = await runPreflight([
      createForbiddenPathCheck({ files: ['config/prod.env', 'src/a.ts'], patterns: ['*.env', 'config/prod.*'] }),
    ]);
    expect(report.ok).toBe(false);
    expect(report.blocked[0]).toContain('config/prod.env');
  });

  it('非必需项失败只告警', async () => {
    const report = await runPreflight([createCommitMessageCheck('update stuff')]);
    expect(report.ok).toBe(true);
    expect(report.warnings).toHaveLength(1);
  });

  it('检查项抛错按失败处理', async () => {
    const report = await runPreflight([
      {
        name: 'boom',
        run: () => {
          throw new Error('炸了');
        },
      },
    ]);
    expect(report.ok).toBe(false);
    expect(report.blocked[0]).toContain('炸了');
  });
});

describe('来源标记', () => {
  it('规范化 JSON 键序稳定', () => {
    expect(canonicalJson({ b: 1, a: 2 })).toBe(canonicalJson({ a: 2, b: 1 }));
    expect(sha256Hex('x')).toHaveLength(64);
  });

  it('凭据亲和度不含账号明文', () => {
    const affinity = createCredentialAffinity({ account: 'user@example.com', token: 't' });
    expect(affinity.startsWith('credential-affinity/v1:sha256:')).toBe(true);
    expect(affinity).not.toContain('user@example.com');
  });

  it('私有元数据被剥除', () => {
    const redacted = redactPrivateMetadata({ email: 'a@b.c', organizationName: 'Org', model: 'x' }) as Record<string, unknown>;
    expect(redacted.email).toBeUndefined();
    expect(redacted.organizationName).toBeUndefined();
    expect(redacted.model).toBe('x');
  });

  it('来源标记含产出方与指纹', () => {
    const provenance = createSecurityProvenance({
      account: { id: 'a' },
      planFingerprint: 'plan-fp',
      workflowFingerprint: createWorkflowFingerprint(['rule-a']),
      createdAt: '2025-01-01T00:00:00.000Z',
    });
    expect(provenance.producer.name).toBeTruthy();
    expect(provenance.createdAt).toBe('2025-01-01T00:00:00.000Z');
    expect(String(provenance.metadata.workflowFingerprint)).toContain('workflow/v1:sha256:');
  });
});

describe('导出脱敏', () => {
  it('凭据 / 邮箱 / 用户目录 / 私网地址均被替换', () => {
    const text = [
      'key=' + 'sk-' + 'k'.repeat(40),
      'mail=dev@example.com',
      'C:\\Users\\alice\\project\\a.ts',
      'ip=192.168.1.10',
    ].join('\n');
    const result = anonymizeExport(text);
    expect(result.text).not.toContain('dev@example.com');
    expect(result.text).not.toContain('alice');
    expect(result.text).not.toContain('192.168.1.10');
    expect(result.counts.credentials).toBeGreaterThan(0);
    expect(result.counts.emails).toBe(1);
    expect(result.counts.privateIps).toBe(1);
  });

  it('无敏感内容时原样返回', () => {
    const text = '普通文本，无敏感信息';
    const result = anonymizeExport(text);
    expect(result.text).toBe(text);
    expect(result.counts.credentials).toBe(0);
  });
});
