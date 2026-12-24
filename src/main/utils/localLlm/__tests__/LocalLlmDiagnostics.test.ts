/**
 * 本地 LLM 开发者诊断日志测试：结构化落盘、令牌与堆栈过滤、写入串行与容错。
 *
 * @jest-environment node
 */

import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  LOCAL_LLM_FAULT_CODES,
  type LocalLlmFault,
} from '../../../../shared/localLlm/contracts';
import {
  LocalLlmDiagnostics,
  sanitizeLocalLlmDiagnosticDetail,
  type LocalLlmDiagnosticLogEntry,
} from '../LocalLlmDiagnostics';

// 固定时钟，便于断言时间字段
const FIXED_NOW = new Date('2026-12-19T10:00:00.000Z');

// 每个用例创建的临时目录
const tempRoots: string[] = [];

// 创建一个独立临时目录
async function makeTempRoot(): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), 'local-llm-diagnostics-'));
  tempRoots.push(root);
  return root;
}

// 读取日志文件的全部非空行
async function readLogLines(logFilePath: string): Promise<string[]> {
  const text = await readFile(logFilePath, 'utf8');
  return text.split('\n').filter((line) => line.length > 0);
}

afterEach(async () => {
  for (const root of tempRoots.splice(0)) {
    await rm(root, { recursive: true, force: true });
  }
});

describe('LocalLlmDiagnostics', () => {
  it('按 LocalLlmFault 追加结构化日志行', async () => {
    const root = await makeTempRoot();
    const diagnostics = new LocalLlmDiagnostics({
      logDir: path.join(root, 'logs', 'local-llm'),
      now: () => FIXED_NOW,
    });
    const fault: LocalLlmFault = {
      code: LOCAL_LLM_FAULT_CODES.moduleManifestSignatureInvalid,
      detail: {
        reason: 'signature_mismatch',
        path: 'bin/engine.exe',
        retry_count: 2,
        enabled: false,
        empty: null,
      },
    };
    await diagnostics.recordFault(fault);
    const lines = await readLogLines(diagnostics.logFilePath);
    expect(lines).toHaveLength(1);
    const entry = JSON.parse(lines[0]) as LocalLlmDiagnosticLogEntry;
    expect(entry).toEqual({
      version: 1,
      timestamp: FIXED_NOW.toISOString(),
      fault,
    });
    expect(
      diagnostics.logFilePath.endsWith(
        path.join('local-llm', 'local-llm-diagnostics.jsonl'),
      ),
    ).toBe(true);
  });

  it('连续与并发写入都追加为合法的独立 JSON 行', async () => {
    const root = await makeTempRoot();
    const diagnostics = new LocalLlmDiagnostics({
      logDir: root,
      now: () => FIXED_NOW,
    });
    await diagnostics.recordFault({
      code: LOCAL_LLM_FAULT_CODES.moduleFileMissing,
      detail: { path: 'bin/missing.exe' },
    });
    const concurrentTasks: Array<Promise<void>> = [];
    for (let index = 0; index < 10; index += 1) {
      concurrentTasks.push(
        diagnostics.recordFault({
          code: LOCAL_LLM_FAULT_CODES.moduleFileHashMismatch,
          detail: { path: `bin/file-${index}.exe`, retry_count: index },
        }),
      );
    }
    await Promise.all(concurrentTasks);
    const lines = await readLogLines(diagnostics.logFilePath);
    expect(lines).toHaveLength(11);
    const entries = lines.map(
      (line) => JSON.parse(line) as LocalLlmDiagnosticLogEntry,
    );
    expect(entries[0].fault.code).toBe(LOCAL_LLM_FAULT_CODES.moduleFileMissing);
    expect(
      entries.slice(1).map((entry) => entry.fault.detail?.retry_count),
    ).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it('丢弃令牌、鉴权头、堆栈与原始错误文本等敏感详情', async () => {
    const root = await makeTempRoot();
    const diagnostics = new LocalLlmDiagnostics({
      logDir: root,
      now: () => FIXED_NOW,
    });
    const secret = 'local-llm-secret-token-9f2b7c';
    const opaqueUuid = '550e8400-e29b-41d4-a716-446655440000';
    const opaqueAlphanumeric = 'a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6';
    const opaqueBase64 = 'AbCdEfGhIjKlMnOpQrStUvWxYz012345/6789+abc';
    const rawDetail = {
      reason: 'signature_mismatch',
      path: 'bin/engine.exe',
      retry_count: 2,
      enabled: false,
      empty: null,
      token: secret,
      access_token: secret,
      authorization: `Bearer ${secret}`,
      note: secret,
      opaque_uuid: opaqueUuid,
      opaque_alphanumeric: opaqueAlphanumeric,
      opaque_base64: opaqueBase64,
      message: `Error: request failed with ${secret}\n    at handler (main.js:1:1)`,
      stack: 'Error: boom\n    at handler (main.js:1:1)',
      nested: { api_key: secret, reason: 'ok', detail: { password: secret } },
      mixed: [secret, 'safe_value', { password: secret }, 7],
    };
    await diagnostics.recordFault({
      code: LOCAL_LLM_FAULT_CODES.moduleManifestSignatureInvalid,
      detail: rawDetail,
    });
    const rawText = await readFile(diagnostics.logFilePath, 'utf8');
    expect(rawText).not.toContain(secret);
    expect(rawText).not.toContain(opaqueUuid);
    expect(rawText).not.toContain(opaqueAlphanumeric);
    expect(rawText).not.toContain(opaqueBase64);
    expect(rawText).not.toContain('Bearer');
    expect(rawText).not.toContain('at handler');
    expect(rawText).not.toContain('Error: boom');
    expect(rawText).not.toMatch(
      /token|secret|password|authorization|stack|bearer/i,
    );
    const entry = JSON.parse(rawText.trim()) as LocalLlmDiagnosticLogEntry;
    expect(entry.fault.detail).toEqual({
      reason: 'signature_mismatch',
      path: 'bin/engine.exe',
      retry_count: 2,
      enabled: false,
      empty: null,
      nested: { reason: 'ok' },
      mixed: ['safe_value', 7],
    });
  });

  it('清洗函数拒绝非对象详情并过滤非法键值', () => {
    expect(sanitizeLocalLlmDiagnosticDetail(null)).toBeNull();
    expect(sanitizeLocalLlmDiagnosticDetail('text')).toBeNull();
    expect(sanitizeLocalLlmDiagnosticDetail([1, 2])).toBeNull();
    expect(
      sanitizeLocalLlmDiagnosticDetail({
        bad_key_with_token: 'x',
        'Bad-Key': 'x',
        secret: 'x',
        message: 'raw error text with spaces',
      }),
    ).toBeNull();
    expect(
      sanitizeLocalLlmDiagnosticDetail({
        reason: 'ok',
        'Bad-Key': 'value',
        count: Number.NaN,
        infinite: Number.POSITIVE_INFINITY,
      }),
    ).toEqual({ reason: 'ok' });
  });

  it('非法故障码收敛为 unknown_error，恶意结构与循环详情不会抛出', async () => {
    const root = await makeTempRoot();
    const diagnostics = new LocalLlmDiagnostics({
      logDir: root,
      now: () => FIXED_NOW,
    });
    await diagnostics.recordFault({
      code: 'not_a_real_fault_code',
      detail: { reason: 'ok' },
    } as unknown as LocalLlmFault);
    await diagnostics.recordFault(null as unknown as LocalLlmFault);
    const circular: Record<string, unknown> = { reason: 'ok' };
    circular.self = circular;
    await diagnostics.recordFault({
      code: LOCAL_LLM_FAULT_CODES.internalError,
      detail: circular,
    } as unknown as LocalLlmFault);
    const entries = (await readLogLines(diagnostics.logFilePath)).map(
      (line) => JSON.parse(line) as LocalLlmDiagnosticLogEntry,
    );
    expect(entries[0].fault.code).toBe(LOCAL_LLM_FAULT_CODES.unknownError);
    expect(entries[1].fault).toEqual({
      code: LOCAL_LLM_FAULT_CODES.unknownError,
      detail: null,
    });
    expect(entries[2].fault.code).toBe(LOCAL_LLM_FAULT_CODES.internalError);
    expect(entries[2].fault.detail).not.toBeNull();
  });

  it('日志目录不可写时静默失败，不抛出到调用方', async () => {
    const root = await makeTempRoot();
    const blocker = path.join(root, 'blocker');
    await writeFile(blocker, 'not-a-directory', 'utf8');
    const diagnostics = new LocalLlmDiagnostics({ logDir: blocker });
    await expect(
      diagnostics.recordFault({
        code: LOCAL_LLM_FAULT_CODES.configWriteFailed,
        detail: { reason: 'write_failed' },
      }),
    ).resolves.toBeUndefined();
  });
});
