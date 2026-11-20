/**
 * Sharpshooter 存储测试：原子往返、缺失损坏回退、版本校验、路径逃逸与大小上限。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { consolidateSharpshooterMemories } from '../sharpshooterConsolidateCore';
import { buildSharpshooterDedupeKey } from '../sharpshooterExtractCore';
import type {
  SharpshooterMemoryCandidate,
  SharpshooterMemoryKind,
  SharpshooterMemoryState,
} from '../sharpshooterMemoryTypes';
import {
  loadSharpshooterMemoryState,
  saveSharpshooterMemoryState,
  SharpshooterStorageError,
  SHARPSHOOTER_MEMORY_STORE_FILE,
} from '../sharpshooterStorageCore';

/** 临时工作区 */
let workspaceDir = '';

beforeEach(() => {
  workspaceDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sharpshooter-store-'));
});

afterEach(() => {
  fs.rmSync(workspaceDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
});

/** 构造候选记忆 */
function makeCandidate(text: string, kind: SharpshooterMemoryKind, confidence = 0.8): SharpshooterMemoryCandidate {
  /** 去重键 */
  const dedupeKey = buildSharpshooterDedupeKey(kind, text);
  return {
    id: `cand-${dedupeKey}`,
    dedupeKey,
    kind,
    text,
    source: 'user',
    confidence,
    tags: [kind],
    createdAt: 100,
  };
}

/** 创建含三条记忆与三条事件的状态 */
function createState(): SharpshooterMemoryState {
  /** 累积状态 */
  let state: SharpshooterMemoryState = { memories: [], history: [] };
  /** 三类样本 */
  const samples = [
    makeCandidate('我更喜欢使用 pnpm', 'preference'),
    makeCandidate('我们决定采用 Zustand 作为状态管理', 'decision'),
    makeCandidate('项目使用 Electron 构建桌面应用', 'fact'),
  ];
  for (let index = 0; index < samples.length; index += 1) {
    /** 单步整理结果 */
    const result = consolidateSharpshooterMemories({
      existing: state.memories,
      history: state.history,
      candidates: [samples[index]],
      options: { now: 100 + index },
    });
    state = result.state;
  }
  return state;
}

/** 捕获存储错误码 */
function captureError(run: () => void): string {
  try {
    run();
  } catch (error) {
    return error instanceof SharpshooterStorageError ? error.code : 'unknown';
  }
  return 'none';
}

describe('sharpshooterStorageCore 往返与回退', () => {
  it('保存后重新读取得到相同状态', () => {
    const state = createState();
    const saved = saveSharpshooterMemoryState({ workspaceDir }, state);
    expect(saved.memories).toBe(3);
    expect(saved.history).toBe(3);
    expect(fs.existsSync(saved.filePath)).toBe(true);
    const loaded = loadSharpshooterMemoryState({ workspaceDir });
    expect(loaded.status).toBe('loaded');
    expect(loaded.filePath).toBe(saved.filePath);
    expect(loaded.state).toEqual(state);
  });

  it('缺失文件回退空状态', () => {
    const loaded = loadSharpshooterMemoryState({ workspaceDir });
    expect(loaded.status).toBe('missing');
    expect(loaded.state).toEqual({ memories: [], history: [] });
    expect(loaded.filePath).toBe(path.join(workspaceDir, SHARPSHOOTER_MEMORY_STORE_FILE));
  });

  it('损坏 JSON 回退空状态', () => {
    const filePath = path.join(workspaceDir, SHARPSHOOTER_MEMORY_STORE_FILE);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, '{ not-json', 'utf8');
    const loaded = loadSharpshooterMemoryState({ workspaceDir });
    expect(loaded.status).toBe('corrupt');
    expect(loaded.state).toEqual({ memories: [], history: [] });
  });

  it('结构非法回退空状态', () => {
    const filePath = path.join(workspaceDir, SHARPSHOOTER_MEMORY_STORE_FILE);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(
      filePath,
      JSON.stringify({ version: 1, state: { memories: [{ id: '' }], history: [] } }),
      'utf8',
    );
    expect(loadSharpshooterMemoryState({ workspaceDir }).status).toBe('corrupt');
  });

  it('版本不支持时返回 unsupported', () => {
    const filePath = path.join(workspaceDir, SHARPSHOOTER_MEMORY_STORE_FILE);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify({ version: 99, state: createState() }), 'utf8');
    const loaded = loadSharpshooterMemoryState({ workspaceDir });
    expect(loaded.status).toBe('unsupported');
    expect(loaded.state.memories).toHaveLength(0);
  });

  it('读取时按记忆与历史上限裁剪', () => {
    saveSharpshooterMemoryState({ workspaceDir }, createState());
    const loaded = loadSharpshooterMemoryState({ workspaceDir, maxMemories: 2, maxHistory: 2 });
    expect(loaded.state.memories).toHaveLength(2);
    expect(loaded.state.history).toHaveLength(2);
  });
});

describe('sharpshooterStorageCore 路径与容量约束', () => {
  it('拒绝相对路径逃逸', () => {
    const code = captureError(() => loadSharpshooterMemoryState({ workspaceDir, filePath: '../outside.json' }));
    expect(code).toBe('invalid-path');
  });

  it('拒绝工作区外的绝对路径', () => {
    const outside = path.join(os.tmpdir(), `sharpshooter-outside-${process.pid}.json`);
    const code = captureError(() =>
      saveSharpshooterMemoryState({ workspaceDir, filePath: outside }, createState()),
    );
    expect(code).toBe('invalid-path');
  });

  it('允许工作区内嵌套相对路径并创建目录', () => {
    const saved = saveSharpshooterMemoryState(
      { workspaceDir, filePath: 'nested/state/memories.json' },
      createState(),
    );
    expect(fs.existsSync(saved.filePath)).toBe(true);
    expect(loadSharpshooterMemoryState({ workspaceDir, filePath: 'nested/state/memories.json' }).status).toBe(
      'loaded',
    );
  });

  it('保存内容超过上限时拒绝写入', () => {
    const state = createState();
    state.memories[0].text = `必须${'长'.repeat(2000)}`;
    const code = captureError(() => saveSharpshooterMemoryState({ workspaceDir, maxBytes: 512 }, state));
    expect(code).toBe('store-too-large');
    expect(fs.existsSync(path.join(workspaceDir, SHARPSHOOTER_MEMORY_STORE_FILE))).toBe(false);
  });

  it('读取超大文件按损坏回退', () => {
    const filePath = path.join(workspaceDir, SHARPSHOOTER_MEMORY_STORE_FILE);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, 'x'.repeat(2048), 'utf8');
    expect(loadSharpshooterMemoryState({ workspaceDir, maxBytes: 512 }).status).toBe('corrupt');
  });

  it('保存时裁剪历史且不残留临时文件', () => {
    const state = createState();
    const saved = saveSharpshooterMemoryState({ workspaceDir, maxHistory: 1 }, state);
    expect(saved.history).toBe(1);
    const directory = path.dirname(saved.filePath);
    expect(fs.readdirSync(directory).filter((name) => name.endsWith('.tmp'))).toHaveLength(0);
    expect(loadSharpshooterMemoryState({ workspaceDir }).state.history).toHaveLength(1);
  });

  it('非法状态结构拒绝保存', () => {
    const invalid = { memories: [{ id: '' }], history: [] } as unknown as SharpshooterMemoryState;
    expect(captureError(() => saveSharpshooterMemoryState({ workspaceDir }, invalid))).toBe('invalid-schema');
  });
});
