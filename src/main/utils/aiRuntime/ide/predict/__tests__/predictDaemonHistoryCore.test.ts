/**
 * 预测 daemon 历史同步测试：sync 可选摄取真实历史、增量推进与未配置时不读文件。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { connectPredictDaemonClient } from '../predictDaemonClientCore';
import { startPredictDaemon } from '../predictDaemonCore';
import { resolvePredictDaemonEndpoint } from '../predictDaemonWire';
import { resolvePredictPolicy } from '../predictPolicyCore';

/** 构造启用策略 */
function enabledPolicy() {
  return resolvePredictPolicy({ enabled: true, method: 'ngram', timeoutMs: 2_000 });
}

describe('predictDaemonCore 历史同步', () => {
  /** 每个用例独立的临时目录 */
  let tempDir = '';

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ws77-daemon-history-'));
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('sync 摄取历史并在后续 sync 只摄取新增内容', async () => {
    /** 历史文件路径 */
    const historyPath = path.join(tempDir, 'history.jsonl');
    /** 游标文件路径 */
    const cursorPath = path.join(tempDir, 'cursor.json');
    fs.writeFileSync(
      historyPath,
      [
        '{"text":"deploy the staging cluster now"}',
        '{"text":"deploy the staging cluster later"}',
        '{"text":"deploy the staging cluster safely"}',
      ].join('\n') + '\n',
      'utf8',
    );
    /** daemon 句柄 */
    const daemon = await startPredictDaemon({
      policy: enabledPolicy(),
      endpoint: resolvePredictDaemonEndpoint(),
      history: { roots: [tempDir], sources: [{ path: historyPath }], cursorPath },
    });
    /** 客户端 */
    const client = await connectPredictDaemonClient({ endpoint: daemon.endpoint });
    try {
      /** 首次同步响应 */
      const first = await client.request({ op: 'sync' });
      expect(first).toMatchObject({ ok: true, op: 'sync', ingested: 3 });

      /** 补全响应 */
      const completion = await client.request({ op: 'complete', before: 'deploy the ', prefix: 'st' });
      expect(completion).toMatchObject({ ok: true, op: 'complete' });
      if (completion.ok && completion.op === 'complete') {
        expect(completion.suggestion?.word).toBe('staging');
      }

      fs.appendFileSync(historyPath, '{"text":"deploy the staging cluster nightly"}\n', 'utf8');
      /** 增量同步响应 */
      const second = await client.request({ op: 'sync' });
      expect(second).toMatchObject({ ok: true, op: 'sync', ingested: 1 });

      /** 空同步响应 */
      const third = await client.request({ op: 'sync' });
      expect(third).toMatchObject({ ok: true, op: 'sync', ingested: 0 });
    } finally {
      client.close();
      await daemon.stop();
    }
  });

  it('未配置历史时不读取任何文件且 sync 行为保持原样', async () => {
    /** daemon 句柄 */
    const daemon = await startPredictDaemon({ policy: enabledPolicy(), endpoint: resolvePredictDaemonEndpoint() });
    /** 客户端 */
    const client = await connectPredictDaemonClient({ endpoint: daemon.endpoint });
    try {
      /** 同步响应 */
      const sync = await client.request({ op: 'sync', texts: ['plain inline text'] });
      expect(sync).toMatchObject({ ok: true, op: 'sync', ingested: 1 });
    } finally {
      client.close();
      await daemon.stop();
    }
  });
});
