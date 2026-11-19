/**
 * Stencil 标注持久化测试：原子往返、缺失损坏回退、版本校验、路径逃逸与大小上限。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  createStencilAnnotation,
  createStencilAnnotationState,
  type CreateStencilAnnotationInput,
  type StencilAnnotationState,
} from '../stencilAnnotationCore';
import {
  loadStencilAnnotationState,
  saveStencilAnnotationState,
  StencilAnnotationStorageError,
  STENCIL_ANNOTATION_STORE_FILE,
} from '../stencilAnnotationStorageCore';

/** 临时工作区 */
let workspaceDir = '';

beforeEach(() => {
  workspaceDir = fs.mkdtempSync(path.join(os.tmpdir(), 'stencil-store-'));
});

afterEach(() => {
  fs.rmSync(workspaceDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
});

/** 创建默认输入 */
function createInput(id: string, note: string): CreateStencilAnnotationInput {
  return {
    id,
    target: { kind: 'selector', value: `#${id}` },
    note,
    author: 'alice',
    createdAt: 100,
  };
}

/** 创建含两条标注的状态 */
function createState(): StencilAnnotationState {
  const first = createStencilAnnotation(createStencilAnnotationState(), createInput('ann-1', '第一条'));
  return createStencilAnnotation(first, createInput('ann-2', '第二条'));
}

/** 捕获存储错误码 */
function captureError(run: () => void): string {
  try {
    run();
  } catch (error) {
    return error instanceof StencilAnnotationStorageError ? error.code : 'unknown';
  }
  return 'none';
}

describe('stencilAnnotationStorageCore 往返与回退', () => {
  it('保存后重新读取得到相同状态', () => {
    const state = createState();
    const saved = saveStencilAnnotationState({ workspaceDir }, state);
    expect(saved.annotations).toBe(2);
    expect(saved.history).toBe(2);
    expect(fs.existsSync(saved.filePath)).toBe(true);
    const loaded = loadStencilAnnotationState({ workspaceDir });
    expect(loaded.status).toBe('loaded');
    expect(loaded.filePath).toBe(saved.filePath);
    expect(loaded.state).toEqual(state);
  });

  it('缺失文件回退空状态', () => {
    const loaded = loadStencilAnnotationState({ workspaceDir });
    expect(loaded.status).toBe('missing');
    expect(loaded.state).toEqual(createStencilAnnotationState());
    expect(loaded.filePath).toBe(path.join(workspaceDir, STENCIL_ANNOTATION_STORE_FILE));
  });

  it('损坏 JSON 回退空状态', () => {
    const filePath = path.join(workspaceDir, STENCIL_ANNOTATION_STORE_FILE);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, '{ not-json', 'utf8');
    const loaded = loadStencilAnnotationState({ workspaceDir });
    expect(loaded.status).toBe('corrupt');
    expect(loaded.state).toEqual(createStencilAnnotationState());
  });

  it('结构非法回退空状态', () => {
    const filePath = path.join(workspaceDir, STENCIL_ANNOTATION_STORE_FILE);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify({ version: 1, state: { annotations: 'bad', history: [] } }), 'utf8');
    expect(loadStencilAnnotationState({ workspaceDir }).status).toBe('corrupt');
  });

  it('模式版本不支持时返回 unsupported', () => {
    const filePath = path.join(workspaceDir, STENCIL_ANNOTATION_STORE_FILE);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const state = createState();
    fs.writeFileSync(filePath, JSON.stringify({ version: 99, state }), 'utf8');
    const loaded = loadStencilAnnotationState({ workspaceDir });
    expect(loaded.status).toBe('unsupported');
    expect(loaded.state.annotations).toHaveLength(0);
  });

  it('读取时按历史上限裁剪', () => {
    const state = createState();
    saveStencilAnnotationState({ workspaceDir }, state);
    const loaded = loadStencilAnnotationState({ workspaceDir, maxHistory: 1 });
    expect(loaded.state.history).toHaveLength(1);
    expect(loaded.state.annotations).toHaveLength(2);
  });
});

describe('stencilAnnotationStorageCore 路径与容量约束', () => {
  it('拒绝相对路径逃逸', () => {
    const code = captureError(() =>
      loadStencilAnnotationState({ workspaceDir, filePath: '../outside.json' }),
    );
    expect(code).toBe('invalid-path');
  });

  it('拒绝工作区外的绝对路径', () => {
    const outside = path.join(os.tmpdir(), `stencil-outside-${process.pid}.json`);
    const code = captureError(() =>
      saveStencilAnnotationState({ workspaceDir, filePath: outside }, createState()),
    );
    expect(code).toBe('invalid-path');
  });

  it('允许工作区内嵌套相对路径并创建目录', () => {
    const saved = saveStencilAnnotationState(
      { workspaceDir, filePath: 'nested/state/annotations.json' },
      createState(),
    );
    expect(fs.existsSync(saved.filePath)).toBe(true);
    expect(loadStencilAnnotationState({ workspaceDir, filePath: 'nested/state/annotations.json' }).status).toBe(
      'loaded',
    );
  });

  it('保存内容超过上限时拒绝写入', () => {
    const state = createStencilAnnotation(
      createStencilAnnotationState(),
      createInput('ann-1', '长'.repeat(2000)),
    );
    const code = captureError(() => saveStencilAnnotationState({ workspaceDir, maxBytes: 512 }, state));
    expect(code).toBe('store-too-large');
    expect(fs.existsSync(path.join(workspaceDir, STENCIL_ANNOTATION_STORE_FILE))).toBe(false);
  });

  it('读取超大文件按损坏回退', () => {
    const filePath = path.join(workspaceDir, STENCIL_ANNOTATION_STORE_FILE);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, 'x'.repeat(2048), 'utf8');
    expect(loadStencilAnnotationState({ workspaceDir, maxBytes: 512 }).status).toBe('corrupt');
  });

  it('保存时裁剪历史且不残留临时文件', () => {
    let state = createStencilAnnotationState();
    for (let index = 0; index < 5; index += 1) {
      state = createStencilAnnotation(state, createInput(`ann-${index}`, `说明 ${index}`));
    }
    const saved = saveStencilAnnotationState({ workspaceDir, maxHistory: 2 }, state);
    expect(saved.history).toBe(2);
    const directory = path.dirname(saved.filePath);
    expect(fs.readdirSync(directory).filter((name) => name.endsWith('.tmp'))).toHaveLength(0);
    expect(loadStencilAnnotationState({ workspaceDir }).state.history).toHaveLength(2);
  });

  it('非法状态结构拒绝保存', () => {
    const invalid = { annotations: [{ id: '' }], history: [] } as unknown as StencilAnnotationState;
    expect(captureError(() => saveStencilAnnotationState({ workspaceDir }, invalid))).toBe('invalid-schema');
  });

  it('读取时丢弃重复内容标注', () => {
    const state = createState();
    const duplicate = {
      ...state.annotations[0],
      id: 'ann-1-copy',
    };
    const payload = {
      version: 1,
      state: { annotations: [...state.annotations, duplicate], history: state.history },
    };
    const filePath = path.join(workspaceDir, STENCIL_ANNOTATION_STORE_FILE);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(payload), 'utf8');
    const loaded = loadStencilAnnotationState({ workspaceDir });
    expect(loaded.status).toBe('loaded');
    expect(loaded.state.annotations.map((item) => item.id)).toEqual(['ann-1', 'ann-2']);
  });
});
