/**
 * @jest-environment node
 */
/**
 * 安全与观测验收（R9）
 *
 * 覆盖 SARIF 导入比较与私有存储、调试包脱敏与归档、service tier 请求决策。
 */
import { describe, expect, it } from '@jest/globals';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import * as tar from 'tar';

import { buildDebugBundle, serializeDebugBundle } from '../../core/debugBundleCore';
import { createDebugBundleArchive } from '../../core/debugBundleArchive';
import { readLogTailFromText } from '../../core/debugBundleTailCore';
import { sanitizeDebugEnv } from '../../core/debugBundleEnvCore';
import { resolveServiceTierForRequest } from '../../core/serviceTierRequestCore';
import { resolveSubagentServiceTier } from '../../core/serviceTierCore';
import {
  normalizeServiceTierSetting,
  validateServiceTierSetting,
} from '../../core/serviceTierSettingsValidationCore';
import { importSarifFile, type SarifImportOutcome } from '../chat/security/sarifImportCore';
import { storeImportedSarif } from '../chat/security/importedScanStoreCore';
import { compareSecurityScanFindings } from '../chat/security/comparisonCore';
import { getSecurityScanBundle, resolveSecurityScanRoot } from '../chat/ideSecurityScanStoreCore';

/** 构造一条 SARIF 结果 */
function sarifResult(ruleId: string, uri: string, message: string): Record<string, unknown> {
  return {
    ruleId,
    level: 'error',
    message: { text: message },
    locations: [{ physicalLocation: { artifactLocation: { uri }, region: { startLine: 3 } } }],
  };
}

/** 构造 SARIF 2.1.0 文档 */
function sarifDocument(results: Array<Record<string, unknown>>): Record<string, unknown> {
  return {
    version: '2.1.0',
    runs: [
      {
        tool: { driver: { name: 'acceptance-scan', version: '2.0.0', rules: [] } },
        results,
      },
    ],
  };
}

/** 写入 SARIF 文件并导入 */
async function importScan(
  file: string,
  results: Array<Record<string, unknown>>,
  repositoryRoot: string,
): Promise<SarifImportOutcome> {
  await fs.writeFile(file, JSON.stringify(sarifDocument(results)), 'utf8');
  return importSarifFile({ filePath: file, repositoryRoot });
}

describe('R9 SARIF 导入比较与私有存储', () => {
  it('两次扫描按指纹比较新增/已修复并可按项目隔离回读', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-r9-sarif-'));
    const repo = path.join(root, 'repo');
    await fs.mkdir(repo);
    try {
      const first = await importScan(
        path.join(root, 'first.sarif'),
        [sarifResult('rule/sql', 'src/a.ts', '注入'), sarifResult('rule/xss', 'src/b.ts', '跨站')],
        repo,
      );
      const second = await importScan(
        path.join(root, 'second.sarif'),
        [sarifResult('rule/xss', 'src/b.ts', '跨站'), sarifResult('rule/secret', 'src/c.ts', '泄漏')],
        repo,
      );
      expect(first.ok).toBe(true);
      expect(second.ok).toBe(true);
      expect(first.producer).toEqual({ name: 'acceptance-scan', version: '2.0.0' });

      const stored = await storeImportedSarif({
        repositoryRoot: repo,
        outcome: first,
        baseRoot: root,
        scanId: 'scan-first',
        createdAt: '2026-01-01T00:00:00.000Z',
      });
      const storedSecond = await storeImportedSarif({
        repositoryRoot: repo,
        outcome: second,
        baseRoot: root,
        scanId: 'scan-second',
        createdAt: '2026-01-02T00:00:00.000Z',
      });
      expect(stored.ok).toBe(true);
      expect(storedSecond.ok).toBe(true);
      const scanRoot = resolveSecurityScanRoot(repo, root);
      const bundle = await getSecurityScanBundle('scan-first', scanRoot);
      const bundleSecond = await getSecurityScanBundle('scan-second', scanRoot);
      expect(bundle).not.toBeNull();
      expect(bundleSecond).not.toBeNull();

      const comparison = compareSecurityScanFindings({
        before: bundle!.findings,
        after: bundleSecond!.findings,
      });
      expect(comparison.resolved.map((item) => item.ruleId)).toEqual(['rule/sql']);
      expect(comparison.introduced.map((item) => item.ruleId)).toEqual(['rule/secret']);
      expect(comparison.persistent.map((item) => item.after.ruleId)).toEqual(['rule/xss']);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});

describe('R9 调试包', () => {
  it('环境与错误脱敏，日志尾部有界并生成可读 tar.gz', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-r9-bundle-'));
    const logsDir = path.join(root, 'logs');
    const artifactsDir = path.join(root, 'artifacts');
    const sessionFile = path.join(root, 'session.jsonl');
    await fs.mkdir(logsDir, { recursive: true });
    await fs.mkdir(artifactsDir, { recursive: true });
    await fs.writeFile(path.join(artifactsDir, 'trace.json'), '{"ok":true}', 'utf8');
    await fs.writeFile(sessionFile, '{"role":"user"}\n', 'utf8');
    const longLog = Array.from({ length: 6000 }, (_, index) => `line-${index}`).join('\n');
    await fs.writeFile(path.join(logsDir, 'runtime.log'), longLog, 'utf8');
    try {
      const env = sanitizeDebugEnv({
        ComSpec: 'C:\\Windows\\System32\\cmd.exe',
        API_KEY: 'sk-live-abcdefghijklmnopqrst',
        HOME: 'C:\\Users\\alice',
      });
      expect(env.API_KEY).toBe('[REDACTED]');
      expect(env.ComSpec).toBe('C:\\Windows\\System32\\cmd.exe');
      expect(env.HOME).toBeUndefined();

      const tail = readLogTailFromText(longLog);
      expect(tail.split('\n')).toHaveLength(5000);
      expect(tail).toContain('line-5999');
      expect(tail).not.toContain('line-999\n');

      const bundle = buildDebugBundle({
        versions: { app: '0.0.3' },
        environment: env,
        events: [{ type: 'turn', detail: 'Bearer abcdefghijklmnopqrstuvwxyz012345' }],
        errors: [new Error('request failed token=sk-live-abcdefghijklmnopqrst')],
        notes: ['复现步骤'],
      });
      const serialized = serializeDebugBundle(bundle);
      expect(serialized).not.toContain('sk-live-abcdefghijklmnopqrst');
      expect(serialized).not.toContain('abcdefghijklmnopqrstuvwxyz012345');

      const archive = await createDebugBundleArchive({
        dir: path.join(root, 'bundles'),
        threadId: 'thread/r9',
        bundle,
        sessionFile,
        artifactsDir,
        logsDir,
        env,
      });
      expect(archive.path).not.toBeNull();
      expect(archive.degraded).toBe(false);
      expect(archive.files).toEqual(
        expect.arrayContaining([
          'debug-bundle.json',
          'env.json',
          'system.json',
          'session.jsonl',
          'logs.txt',
        ]),
      );
      const entries: string[] = [];
      await tar.list({ file: archive.path!, onReadEntry: (entry) => entries.push(entry.path) });
      expect(entries).toEqual(
        expect.arrayContaining([
          'debug-bundle.json',
          'env.json',
          'system.json',
          'session.jsonl',
          'logs.txt',
        ]),
      );
      expect(entries.some((entry) => entry.startsWith('artifacts/'))).toBe(true);
      expect(entries).toContain('logs.txt');
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});

describe('R9 service tier', () => {
  it('请求决策按族枚举，子代理继承，未知值拒绝', () => {
    expect(resolveServiceTierForRequest({ family: 'openai', requested: 'flex' })).toMatchObject({
      tier: 'flex',
      degraded: false,
      costMultiplier: 0.5,
    });
    expect(
      resolveServiceTierForRequest({ family: 'anthropic', requested: 'ultrafast' }),
    ).toMatchObject({ omittedReason: 'family-unsupported', degraded: true });
    expect(
      resolveServiceTierForRequest({
        family: 'openai',
        requested: 'ultrafast',
        advertisedTiers: ['flex'],
      }),
    ).toMatchObject({ omittedReason: 'not-advertised', degraded: true });
    expect(resolveServiceTierForRequest({ family: 'openai', requested: 'auto' })).toMatchObject({
      omittedReason: 'auto',
      degraded: false,
    });

    const inherited = { openai: 'flex' as const, anthropic: 'priority' as const };
    expect(resolveSubagentServiceTier('inherit', inherited)).toBe(inherited);
    expect(resolveSubagentServiceTier('priority', inherited)).toMatchObject({
      openai: 'priority',
    });

    expect(normalizeServiceTierSetting('claude-only')).toEqual({ anthropic: 'priority' });
    expect(() => validateServiceTierSetting({ unknown: 'flex' })).toThrow('未知供应商族');
    expect(() => validateServiceTierSetting({ openai: 'ultrafast' })).not.toThrow();
    expect(() => validateServiceTierSetting({ anthropic: 'ultrafast' })).toThrow(
      '不支持服务等级',
    );
  });
});
