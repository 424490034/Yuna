/**
 * findCascadeCore 集成测试（假判官 + 真实临时工作区）：
 * 验证 judge 级联路径遵守 max_results 截断，并在结果文本中给出结果数提示。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { runFindCascade } from '../findCascadeCore';
import type { FindJudge } from '../findJudgeRunner';
import { DEFAULT_SEARCH_SETTINGS } from '../../../../../../../shared/ide/searchSettings';

jest.setTimeout(30_000);

// 测试环境的 AbortSignal 缺少 timeout 静态方法，补齐以支撑级联超时逻辑
if (typeof AbortSignal.timeout !== 'function') {
  AbortSignal.timeout = (milliseconds: number): AbortSignal => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(new Error(`timeout after ${milliseconds}ms`)), milliseconds);
    return controller.signal;
  };
}

// 测试环境的 AbortSignal 缺少 any 静态方法，补齐以支撑信号合并逻辑
if (typeof AbortSignal.any !== 'function') {
  AbortSignal.any = (signals: readonly AbortSignal[]): AbortSignal => {
    const controller = new AbortController();
    for (const signal of signals) {
      if (signal.aborted) {
        controller.abort(signal.reason);
        break;
      }
      signal.addEventListener('abort', () => controller.abort(signal.reason), { once: true });
    }
    return controller.signal;
  };
}

/** 全部判为命中的假判官 */
function createAlwaysHitJudge(): FindJudge {
  return {
    kind: 'native',
    label: 'test',
    async judge(request) {
      const answers: Record<string, number> = {};
      for (const key of Object.keys(request.questions)) {
        answers[key] = 1;
      }
      return answers;
    },
  };
}

/** 建临时工作区（真实路径下新建，避免软链路径差异） */
function makeWorkspace(): string {
  return fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'find-cascade-'));
}

/** 写文件（自动建父目录） */
function write(root: string, rel: string, content: string): void {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content, 'utf-8');
}

describe('runFindCascade max_results 截断', () => {
  /** 临时工作区根目录 */
  let root = '';

  beforeAll(() => {
    root = makeWorkspace();
    // 三个文件都包含关键词 alphaWidget，假判官全部判命中
    write(
      root,
      'src/a.ts',
      ['export const alphaWidget = 1;', 'export const helper = alphaWidget + 2;', 'export const other = 3;', ''].join('\n'),
    );
    write(
      root,
      'src/b.ts',
      ['export function betaWidget(): number {', '  return alphaWidget;', '}', ''].join('\n'),
    );
    write(
      root,
      'src/c.ts',
      ["const gammaWidget = 'alphaWidget';", 'export default gammaWidget;', ''].join('\n'),
    );
  });

  afterAll(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('不传 maxResults：命中不截断且文本不含提示行', async () => {
    const result = await runFindCascade({
      root,
      query: 'alphaWidget',
      extraKeywords: ['alphaWidget'],
      searchSettings: DEFAULT_SEARCH_SETTINGS,
      judge: createAlwaysHitJudge(),
    });
    expect(result.hits.length).toBeGreaterThan(1);
    expect(result.totalHits).toBe(result.hits.length);
    expect(result.text).not.toContain('showing first');
  });

  it('传 maxResults: 1：命中截断为 1 且文本含截断提示', async () => {
    const maxResults = 1;
    const result = await runFindCascade({
      root,
      query: 'alphaWidget',
      extraKeywords: ['alphaWidget'],
      searchSettings: DEFAULT_SEARCH_SETTINGS,
      judge: createAlwaysHitJudge(),
      ...(maxResults === undefined ? {} : { maxResults }),
    });
    expect(result.hits).toHaveLength(1);
    expect(result.totalHits).toBeGreaterThan(1);
    expect(result.text).toContain(
      `(showing first 1 hits of ${result.totalHits}; narrow the query or raise max_results)`,
    );
  });

  it('结果阈值可配：验证分低于阈值时不上榜并回显阈值', async () => {
    const result = await runFindCascade({
      root,
      query: 'alphaWidget',
      extraKeywords: ['alphaWidget'],
      searchSettings: DEFAULT_SEARCH_SETTINGS,
      threshold: 0.5,
      judge: {
        kind: 'native',
        label: 'threshold',
        async judge(request) {
          // 验证请求 state 带 file；返回低于阈值的分数
          const score = request.state.file !== undefined ? 0.3 : 0.5;
          const answers: Record<string, number> = {};
          for (const key of Object.keys(request.questions)) {
            answers[key] = score;
          }
          return answers;
        },
      },
    });
    expect(result.hits).toHaveLength(0);
    expect(result.threshold).toBe(0.5);
    expect(result.text).toContain('τ 0.50');
  });

  it('截止时间只结束验证：返回已验证部分并标记 timeout', async () => {
    const deadlineController = new AbortController();
    const result = await runFindCascade({
      root,
      query: 'alphaWidget',
      extraKeywords: ['alphaWidget'],
      searchSettings: DEFAULT_SEARCH_SETTINGS,
      judge: {
        kind: 'native',
        label: 'deadline',
        async judge(request) {
          // 验证阶段触发截止时间，模拟验证被墙钟预算切断
          if (request.state.file !== undefined) {
            const reason = new Error('deadline');
            deadlineController.abort(reason);
            throw reason;
          }
          const answers: Record<string, number> = {};
          for (const key of Object.keys(request.questions)) {
            answers[key] = 1;
          }
          return answers;
        },
      },
      deadline: deadlineController.signal,
    });
    expect(result.timeout).toBeDefined();
    expect(result.timeout?.passages).toBeGreaterThan(0);
    expect(result.timeout?.verified).toBe(0);
    expect(result.coverage).toBe('partial');
    expect(result.text).toContain('timed out');
  });
});
