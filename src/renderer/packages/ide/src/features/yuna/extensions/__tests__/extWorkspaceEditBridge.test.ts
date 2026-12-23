/**
 * WorkspaceEdit 落盘桥测试：文本替换偏移换算、模型内/未打开文件两路应用、资源文件操作映射。
 */

import { URI } from '@codingame/monaco-vscode-api/vscode/vs/base/common/uri';
import { ResourceFileEdit, ResourceTextEdit } from '@codingame/monaco-vscode-api/vscode/vs/editor/browser/services/bulkEditService';
import {
  applyTextReplacement,
  createWorkspaceEditBridge,
  installWorkspaceEditFsBridge,
  isWorkspaceEditFsBridgeInstalled,
  offsetAt,
  resetWorkspaceEditFsBridge,
  type WorkspaceEditFsDeps,
} from '../../../../../../agent-chat/src/extensions/extWorkspaceEditBridge';

/** 官方 ESM 边界 mock：URI 直通（fsPath 即路径串） */
jest.mock('@codingame/monaco-vscode-api/vscode/vs/base/common/uri', () => ({
  URI: {
    file: (path: string) => ({
      toString: () => path,
      fsPath: path,
    }),
  },
}));

/** 官方 ESM 边界 mock：bulkEditService 供轻量实现（is 判定 + 类身份） */
jest.mock('@codingame/monaco-vscode-api/vscode/vs/editor/browser/services/bulkEditService', () => {
  class ResourceEdit {
    metadata?: unknown;
    constructor(metadata?: unknown) {
      this.metadata = metadata;
    }
  }
  class MockResourceTextEdit extends ResourceEdit {
    resource: unknown;
    textEdit: unknown;
    versionId?: number;
    static is(candidate: unknown): candidate is MockResourceTextEdit {
      return !!candidate && typeof candidate === 'object' && 'textEdit' in candidate && 'resource' in candidate;
    }
    constructor(resource: unknown, textEdit: unknown, versionId?: number, metadata?: unknown) {
      super(metadata);
      this.resource = resource;
      this.textEdit = textEdit;
      this.versionId = versionId;
    }
  }
  class MockResourceFileEdit extends ResourceEdit {
    oldResource: unknown;
    newResource: unknown;
    options: unknown;
    static is(candidate: unknown): candidate is MockResourceFileEdit {
      return !!candidate && typeof candidate === 'object' && ('newResource' in candidate || 'oldResource' in candidate);
    }
    constructor(oldResource: unknown, newResource: unknown, options?: unknown, metadata?: unknown) {
      super(metadata);
      this.oldResource = oldResource;
      this.newResource = newResource;
      this.options = options;
    }
  }
  return { ResourceEdit, ResourceTextEdit: MockResourceTextEdit, ResourceFileEdit: MockResourceFileEdit };
});

/** 构造模型服务 mock（内存模型集合） */
function makeModelService(models: Map<string, { content: string }>) {
  const applied: Array<{ uri: string; edits: Array<{ range: unknown; text: string }> }> = [];
  return {
    applied,
    getModel(resource: URI) {
      const entry = models.get(resource.toString());
      if (!entry) {
        return null;
      }
      return {
        pushEditOperations(edits: Array<{ range: unknown; text: string }>) {
          applied.push({ uri: resource.toString(), edits });
        },
        pushStackElement: () => undefined,
      };
    },
  };
}

/** 构造 fs 依赖 mock（内存文件系统 + 调用记录） */
function makeFsDeps(files: Map<string, string>): WorkspaceEditFsDeps & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    async readFile(absPath) {
      calls.push(`read:${absPath}`);
      return files.get(absPath) ?? null;
    },
    async writeFile(absPath, content) {
      calls.push(`write:${absPath}`);
      files.set(absPath, content);
      return true;
    },
    async createFile(absPath, content) {
      calls.push(`create:${absPath}`);
      files.set(absPath, content);
      return true;
    },
    async renameFile(oldAbsPath, newAbsPath) {
      calls.push(`rename:${oldAbsPath}->${newAbsPath}`);
      const content = files.get(oldAbsPath);
      if (content === undefined) {
        return false;
      }
      files.delete(oldAbsPath);
      files.set(newAbsPath, content);
      return true;
    },
    async deleteFile(absPath) {
      calls.push(`delete:${absPath}`);
      return files.delete(absPath);
    },
    async exists(absPath) {
      return files.has(absPath);
    },
  };
}

describe('offsetAt / applyTextReplacement（区间换算纯函数）', () => {
  it('行列表偏移换算（1-based 行列）', () => {
    const text = 'abc\ndef\nghi';
    expect(offsetAt(text, 1, 1)).toBe(0);
    expect(offsetAt(text, 2, 1)).toBe(4);
    expect(offsetAt(text, 3, 2)).toBe(9);
  });

  it('越界行列钳制到缓冲边界', () => {
    const text = 'abc';
    expect(offsetAt(text, 99, 99)).toBe(3);
    expect(offsetAt(text, 1, 99)).toBe(3);
  });

  it('区间替换：单行内替换', () => {
    expect(applyTextReplacement('hello world', { startLineNumber: 1, startColumn: 7, endLineNumber: 1, endColumn: 12 }, 'monaco')).toBe('hello monaco');
  });

  it('区间替换：跨行替换', () => {
    expect(applyTextReplacement('aaa\nbbb\nccc', { startLineNumber: 1, startColumn: 2, endLineNumber: 3, endColumn: 2 }, 'X')).toBe('aXcc');
  });

  it('非法区间（缺行号）返回 null', () => {
    expect(applyTextReplacement('abc', undefined, 'X')).toBeNull();
    expect(applyTextReplacement('abc', {}, 'X')).toBeNull();
  });
});

describe('createWorkspaceEditBridge（bulkEdit 应用）', () => {
  beforeEach(() => {
    resetWorkspaceEditFsBridge();
  });

  it('模型存在：走官方模型编辑语义（不落盘）', async () => {
    const uri = URI.file('D:/w/open.ts');
    const models = new Map([[uri.toString(), { content: 'line1' }]]);
    const modelService = makeModelService(models);
    const bridge = createWorkspaceEditBridge(modelService);
    const result = await bridge.apply([
      new ResourceTextEdit(uri, { range: { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 6 }, text: 'changed' }),
    ]);
    expect(result.isApplied).toBe(true);
    expect(modelService.applied).toHaveLength(1);
    expect(isWorkspaceEditFsBridgeInstalled()).toBe(false);
  });

  it('模型缺失：走 fs 通道读盘-改-写回', async () => {
    const uri = URI.file('D:/w/closed.txt');
    const fs = makeFsDeps(new Map([[uri.fsPath, 'hello']]));
    installWorkspaceEditFsBridge(fs);
    const bridge = createWorkspaceEditBridge(makeModelService(new Map()));
    const result = await bridge.apply([
      new ResourceTextEdit(uri, { range: { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 6 }, text: 'bye' }),
    ]);
    expect(result.isApplied).toBe(true);
    expect(fs.calls).toEqual([`read:${uri.fsPath}`, `write:${uri.fsPath}`]);
    // 写回后磁盘内容为替换结果
    const written = await fs.readFile(uri.fsPath);
    expect(written).toBe('bye');
  });

  it('模型缺失且未装配 fs 依赖：计失败不抛错', async () => {
    const uri = URI.file('D:/w/none.txt');
    const bridge = createWorkspaceEditBridge(makeModelService(new Map()));
    const result = await bridge.apply([
      new ResourceTextEdit(uri, { range: { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 1 }, text: 'x' }),
    ]);
    expect(result.isApplied).toBe(false);
  });

  it('ResourceFileEdit create/rename/delete 映射 fs 通道', async () => {
    const fs = makeFsDeps(new Map([['D:/w/old.txt', 'data']]));
    installWorkspaceEditFsBridge(fs);
    const bridge = createWorkspaceEditBridge(makeModelService(new Map()));
    await bridge.apply([
      new ResourceFileEdit(undefined, URI.file('D:/w/new.txt')),
      new ResourceFileEdit(URI.file('D:/w/old.txt'), URI.file('D:/w/moved.txt')),
      new ResourceFileEdit(URI.file('D:/w/gone.txt'), undefined),
    ]);
    expect(fs.calls).toContain('create:D:/w/new.txt');
    expect(fs.calls).toContain('rename:D:/w/old.txt->D:/w/moved.txt');
    expect(fs.calls).toContain('delete:D:/w/gone.txt');
  });

  it('WorkspaceEdit 对象形态（edits 数组包装）与数组形态等价', async () => {
    const uri = URI.file('D:/w/open2.ts');
    const models = new Map([[uri.toString(), { content: 'x' }]]);
    const modelService = makeModelService(models);
    const bridge = createWorkspaceEditBridge(modelService);
    const result = await bridge.apply({
      edits: [new ResourceTextEdit(uri, { range: { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 2 }, text: 'y' })],
    });
    expect(result.isApplied).toBe(true);
    expect(modelService.applied).toHaveLength(1);
  });
});
