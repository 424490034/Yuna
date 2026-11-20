/**
 * Monaco 编辑器实例注册表测试：登记/注销/路径更新/快照语义。
 */

import type { editor as MonacoEditorNS } from 'monaco-editor';
import {
  getMonacoEditor,
  getMonacoEditorSnapshot,
  registerMonacoEditor,
  unregisterMonacoEditor,
  updateMonacoEditorPath,
} from '../monacoEditorRegistry';

/** 构造测试用编辑器实例（只断言身份，不依赖真实编辑器行为） */
function makeFakeEditor(id: string): MonacoEditorNS.IStandaloneCodeEditor {
  return { __testEditorId: id } as unknown as MonacoEditorNS.IStandaloneCodeEditor;
}

describe('monacoEditorRegistry', () => {
  beforeEach(() => {
    // 每个用例从干净注册表出发，避免用例间残留
    getMonacoEditorSnapshot().forEach((entry) => unregisterMonacoEditor(entry.groupId));
  });

  it('登记后可按组查询实例与路径', () => {
    const editor = makeFakeEditor('e1');
    registerMonacoEditor({ groupId: 'g1', path: 'file:///a.ts', editor });
    expect(getMonacoEditor('g1')).toBe(editor);
    expect(getMonacoEditorSnapshot().find((entry) => entry.groupId === 'g1')?.path).toBe('file:///a.ts');
  });

  it('重复登记同组覆盖旧实例（实例重挂场景）', () => {
    const first = makeFakeEditor('e1');
    const second = makeFakeEditor('e2');
    registerMonacoEditor({ groupId: 'g1', path: 'file:///a.ts', editor: first });
    registerMonacoEditor({ groupId: 'g1', path: 'file:///a.ts', editor: second });
    expect(getMonacoEditor('g1')).toBe(second);
    expect(getMonacoEditorSnapshot()).toHaveLength(1);
  });

  it('未登记组查询返回 null', () => {
    expect(getMonacoEditor('missing')).toBeNull();
  });

  it('注销后实例与条目移除；重复注销幂等', () => {
    registerMonacoEditor({ groupId: 'g1', path: 'file:///a.ts', editor: makeFakeEditor('e1') });
    unregisterMonacoEditor('g1');
    expect(getMonacoEditor('g1')).toBeNull();
    expect(getMonacoEditorSnapshot()).toHaveLength(0);
    expect(() => unregisterMonacoEditor('g1')).not.toThrow();
  });

  it('路径更新只改当前条目', () => {
    registerMonacoEditor({ groupId: 'g1', path: 'file:///a.ts', editor: makeFakeEditor('e1') });
    registerMonacoEditor({ groupId: 'g2', path: 'file:///b.ts', editor: makeFakeEditor('e2') });
    updateMonacoEditorPath('g1', 'file:///c.ts');
    const snapshot = getMonacoEditorSnapshot();
    expect(snapshot.find((entry) => entry.groupId === 'g1')?.path).toBe('file:///c.ts');
    expect(snapshot.find((entry) => entry.groupId === 'g2')?.path).toBe('file:///b.ts');
  });

  it('路径更新可清空为 null（非文本文档态）', () => {
    registerMonacoEditor({ groupId: 'g1', path: 'file:///a.ts', editor: makeFakeEditor('e1') });
    updateMonacoEditorPath('g1', null);
    expect(getMonacoEditorSnapshot().find((entry) => entry.groupId === 'g1')?.path).toBeNull();
  });

  it('快照返回独立数组，修改不影响注册表', () => {
    registerMonacoEditor({ groupId: 'g1', path: 'file:///a.ts', editor: makeFakeEditor('e1') });
    const snapshot = getMonacoEditorSnapshot();
    snapshot.length = 0;
    expect(getMonacoEditorSnapshot()).toHaveLength(1);
  });
});
