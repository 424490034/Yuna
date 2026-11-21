/**
 * Research 存储核心测试：原子读写、缺失/损坏处理、版本校验、历史裁剪与路径逃逸防护。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createResearchState, type ResearchRunRecord, type ResearchState } from '../researchStateCore';
import {
  RESEARCH_STORE_FILE,
  RESEARCH_STORE_VERSION,
  ResearchStorageError,
  loadResearchState,
  resolveResearchStorageLayout,
  saveResearchState,
} from '../researchStorageCore';

/** 构造测试运行记录 */
function makeRun(index: number): ResearchRunRecord {
  return {
    runId: `run-${index}`,
    command: 'git status',
    startedAt: index,
    finishedAt: index + 1,
    exitCode: 0,
    stopReason: 'completed',
  };
}

/** 构造带指定运行记录的状态 */
function makeState(runs: ResearchRunRecord[]): ResearchState {
  return {
    ...createResearchState(100),
    status: 'completed',
    stopReason: 'completed',
    iteration: runs.length,
    runs,
  };
}

describe('researchStorageCore 原子读写', () => {
  /** 每个用例独立的临时项目目录 */
  let projectDir = '';

  beforeEach(() => {
    projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ws77-research-'));
  });

  afterEach(() => {
    fs.rmSync(projectDir, { recursive: true, force: true });
  });

  it('缺失文件返回默认状态', () => {
    const result = loadResearchState({ projectDir });

    expect(result.status).toBe('missing');
    expect(result.state.status).toBe('idle');
  });

  it('保存后可完整回读且不残留临时文件', () => {
    const state = makeState([makeRun(1)]);
    const saved = saveResearchState({ projectDir }, state);
    const loaded = loadResearchState({ projectDir });

    expect(saved.runs).toBe(1);
    expect(loaded.status).toBe('loaded');
    expect(loaded.state.runs).toEqual([makeRun(1)]);
    expect(fs.readdirSync(projectDir)).toEqual([RESEARCH_STORE_FILE]);
  });

  it('损坏 JSON 与非法模式按损坏处理', () => {
    fs.writeFileSync(path.join(projectDir, RESEARCH_STORE_FILE), '{not-json', 'utf8');
    expect(loadResearchState({ projectDir }).status).toBe('corrupt');

    fs.writeFileSync(
      path.join(projectDir, RESEARCH_STORE_FILE),
      JSON.stringify({ version: RESEARCH_STORE_VERSION, state: { status: 'bogus' } }),
      'utf8',
    );
    expect(loadResearchState({ projectDir }).status).toBe('corrupt');
  });

  it('不支持的版本返回 unsupported', () => {
    fs.writeFileSync(
      path.join(projectDir, RESEARCH_STORE_FILE),
      JSON.stringify({ version: RESEARCH_STORE_VERSION + 1, state: makeState([]) }),
      'utf8',
    );

    expect(loadResearchState({ projectDir }).status).toBe('unsupported');
  });

  it('历史记录按上限保留最新条目', () => {
    const state = makeState([makeRun(1), makeRun(2), makeRun(3), makeRun(4)]);
    const saved = saveResearchState({ projectDir, maxHistory: 2 }, state);
    const loaded = loadResearchState({ projectDir, maxHistory: 2 });

    expect(saved.truncated).toBe(true);
    expect(saved.runs).toBe(2);
    expect(loaded.state.runs.map((run) => run.runId)).toEqual(['run-3', 'run-4']);
  });

  it('路径逃逸被拒绝', () => {
    expect(() =>
      resolveResearchStorageLayout({ projectDir, fileName: '../escape.json' }),
    ).toThrow(ResearchStorageError);

    try {
      resolveResearchStorageLayout({ projectDir, fileName: path.join(projectDir, 'absolute.json') });
      throw new Error('应当拒绝绝对路径文件名');
    } catch (error) {
      expect(error).toBeInstanceOf(ResearchStorageError);
      expect((error as ResearchStorageError).code).toBe('invalid-path');
    }
  });
});
