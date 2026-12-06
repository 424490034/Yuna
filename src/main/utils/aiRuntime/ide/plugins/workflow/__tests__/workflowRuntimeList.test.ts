/**
 * @jest-environment node
 */
/**
 * workflowRuntimeList 工作区清单读写测试：原子写、幂等标记、损坏兜底。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  markWorkflowInitialized,
  readWorkspaceWorkflowEntries,
  unmarkWorkflowInitialized,
  writeWorkspaceWorkflowEntries,
} from '../workflowRuntimeList';

/** 每个用例独立临时工作区 */
let workspaceRoot = '';

beforeEach(() => {
  workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-state-'));
});

afterEach(() => {
  fs.rmSync(workspaceRoot, { recursive: true, force: true });
});

/** 读取状态文件原文 */
function readStateFile(): string {
  return fs.readFileSync(path.join(workspaceRoot, '.yuna', 'workflows.json'), 'utf8');
}

describe('工作区工作流清单', () => {
  it('无工作区时返回空清单', () => {
    expect(readWorkspaceWorkflowEntries(null)).toEqual([]);
  });

  it('文件缺失时返回空清单', () => {
    expect(readWorkspaceWorkflowEntries(workspaceRoot)).toEqual([]);
  });

  it('写入后可读回，并自动创建 .yuna 目录', () => {
    expect(
      writeWorkspaceWorkflowEntries(workspaceRoot, [
        { id: 'idea', initializedAt: '2026-11-30T00:00:00.000Z', version: '1.0.0' },
      ]),
    ).toBe(true);
    expect(fs.existsSync(path.join(workspaceRoot, '.yuna'))).toBe(true);
    expect(readWorkspaceWorkflowEntries(workspaceRoot)).toEqual([
      { id: 'idea', initializedAt: '2026-11-30T00:00:00.000Z', version: '1.0.0' },
    ]);
  });

  it('标记初始化幂等：同 id 不重复', () => {
    markWorkflowInitialized(workspaceRoot, { id: 'idea', initializedAt: '2026-11-30T00:00:00.000Z' });
    markWorkflowInitialized(workspaceRoot, { id: 'idea', initializedAt: '2026-12-01T00:00:00.000Z' });
    const entries = readWorkspaceWorkflowEntries(workspaceRoot);
    expect(entries).toHaveLength(1);
    expect(entries[0].initializedAt).toBe('2026-12-01T00:00:00.000Z');
  });

  it('移除标记只删对应 id', () => {
    writeWorkspaceWorkflowEntries(workspaceRoot, [
      { id: 'idea', initializedAt: '2026-11-30T00:00:00.000Z' },
      { id: 'other', initializedAt: '2026-11-30T00:00:00.000Z' },
    ]);
    expect(unmarkWorkflowInitialized(workspaceRoot, 'idea')).toBe(true);
    expect(readWorkspaceWorkflowEntries(workspaceRoot).map((entry) => entry.id)).toEqual(['other']);
  });

  it('损坏文件返回空清单且不抛错', () => {
    fs.mkdirSync(path.join(workspaceRoot, '.yuna'), { recursive: true });
    fs.writeFileSync(path.join(workspaceRoot, '.yuna', 'workflows.json'), '{not-json', 'utf8');
    expect(readWorkspaceWorkflowEntries(workspaceRoot)).toEqual([]);
  });

  it('非数组 workflows 字段返回空清单', () => {
    fs.mkdirSync(path.join(workspaceRoot, '.yuna'), { recursive: true });
    fs.writeFileSync(path.join(workspaceRoot, '.yuna', 'workflows.json'), '{"workflows":"bad"}', 'utf8');
    expect(readWorkspaceWorkflowEntries(workspaceRoot)).toEqual([]);
  });

  it('过滤非法条目（缺 id 或 id 为空）', () => {
    fs.mkdirSync(path.join(workspaceRoot, '.yuna'), { recursive: true });
    fs.writeFileSync(
      path.join(workspaceRoot, '.yuna', 'workflows.json'),
      JSON.stringify({
        workflows: [
          { id: 'ok', initializedAt: 'x' },
          { id: '  ', initializedAt: 'y' },
          { initializedAt: 'z' },
          null,
        ],
      }),
      'utf8',
    );
    expect(readWorkspaceWorkflowEntries(workspaceRoot).map((entry) => entry.id)).toEqual(['ok']);
  });

  it('写入为格式化 JSON 且以换行结尾', () => {
    writeWorkspaceWorkflowEntries(workspaceRoot, [{ id: 'idea', initializedAt: 't' }]);
    const raw = readStateFile();
    expect(raw.endsWith('\n')).toBe(true);
    expect(raw).toContain('"workflows"');
  });
});
