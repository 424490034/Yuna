/**
 * 预测宿主服务历史测试：增量摄取、游标持久化、损坏游标回退与未配置来源。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { resolvePredictPolicy } from '../predictPolicyCore';
import { createPredictService } from '../predictServiceCore';

/**
 * 构造临时目录。
 * @returns 临时目录路径
 */
function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ws77-service-history-'));
}

/**
 * 构造启用策略。
 * @returns 生效策略
 */
function enabledPolicy() {
  return resolvePredictPolicy({ enabled: true, method: 'ngram', timeoutMs: 2_000 });
}

describe('predictServiceCore 历史增量同步', () => {
  /** 用例临时目录 */
  let tempDir = '';

  beforeEach(() => {
    tempDir = makeTempDir();
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('首次同步摄取全部行，追加后只读取新增行', async () => {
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
    /** 宿主服务 */
    const service = createPredictService({
      policy: enabledPolicy(),
      history: { roots: [tempDir], sources: [{ path: historyPath }], cursorPath },
    });
    await service.start();
    try {
      /** 首次同步 */
      const first = await service.sync();
      expect(first).toMatchObject({ ok: true, ingested: 3, skipped: 0, truncated: false });
      if (!first.ok) return;
      expect(first.sources[0]).toMatchObject({ path: fs.realpathSync(historyPath), status: 'ingested', ingested: 3 });
      expect(service.status().history).toMatchObject({ configured: true, cursorStatus: 'loaded' });
      expect(service.status().history.lastIngest?.ingested).toBe(3);
      expect(fs.existsSync(cursorPath)).toBe(true);

      /** 补全结果 */
      const completion = await service.complete({ before: 'deploy the ', prefix: 'st' });
      expect(completion.ok).toBe(true);
      if (!completion.ok) return;
      expect(completion.suggestion?.word).toBe('staging');

      fs.appendFileSync(historyPath, '{"text":"deploy the staging cluster nightly"}\n', 'utf8');
      /** 增量同步 */
      const second = await service.sync();
      expect(second).toMatchObject({ ok: true, ingested: 1 });

      /** 无变化同步 */
      const third = await service.sync();
      expect(third).toMatchObject({ ok: true, ingested: 0 });
    } finally {
      await service.stop();
    }
  });

  it('可关闭历史摄取只观察内联文本', async () => {
    /** 历史文件路径 */
    const historyPath = path.join(tempDir, 'history.jsonl');
    fs.writeFileSync(historyPath, '{"text":"inline history line"}\n', 'utf8');
    /** 宿主服务 */
    const service = createPredictService({
      policy: enabledPolicy(),
      history: { roots: [tempDir], sources: [{ path: historyPath }] },
    });
    await service.start();
    try {
      /** 仅内联同步 */
      const sync = await service.sync({ texts: ['inline text only'], ingestHistory: false });
      expect(sync).toMatchObject({ ok: true, ingested: 1, sources: [] });
    } finally {
      await service.stop();
    }
  });
});

describe('predictServiceCore 历史异常回退', () => {
  /** 用例临时目录 */
  let tempDir = '';

  beforeEach(() => {
    tempDir = makeTempDir();
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('损坏游标回退为空状态并从文件头重新摄取', async () => {
    /** 历史文件路径 */
    const historyPath = path.join(tempDir, 'history.jsonl');
    /** 游标文件路径 */
    const cursorPath = path.join(tempDir, 'cursor.json');
    fs.writeFileSync(historyPath, '{"text":"recover the history cursor"}\n', 'utf8');
    fs.writeFileSync(cursorPath, '{broken-cursor', 'utf8');
    /** 宿主服务 */
    const service = createPredictService({
      policy: enabledPolicy(),
      history: { roots: [tempDir], sources: [{ path: historyPath }], cursorPath },
    });
    await service.start();
    try {
      expect(service.status().history.cursorStatus).toBe('corrupt');
      /** 同步结果 */
      const sync = await service.sync();
      expect(sync).toMatchObject({ ok: true, ingested: 1 });
      expect(service.status().history.cursorStatus).toBe('loaded');
    } finally {
      await service.stop();
    }
  });

  it('越界来源被拒绝且不影响内联文本', async () => {
    /** 越界历史文件 */
    const outsidePath = path.join(os.tmpdir(), `ws77-outside-${Date.now()}.jsonl`);
    fs.writeFileSync(outsidePath, '{"text":"outside root content"}\n', 'utf8');
    /** 宿主服务 */
    const service = createPredictService({
      policy: enabledPolicy(),
      history: { roots: [tempDir], sources: [{ path: outsidePath }] },
    });
    await service.start();
    try {
      /** 同步结果 */
      const sync = await service.sync({ texts: ['inside inline text'] });
      expect(sync).toMatchObject({ ok: true, ingested: 1 });
      if (!sync.ok) return;
      expect(sync.sources[0]).toMatchObject({ status: 'blocked', ingested: 0 });
    } finally {
      await service.stop();
      fs.rmSync(outsidePath, { force: true });
    }
  });
});
