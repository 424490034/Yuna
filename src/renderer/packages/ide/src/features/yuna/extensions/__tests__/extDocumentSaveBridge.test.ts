/**
 * 文档保存桥测试：事件源行为面、参与链登记与执行、save 落盘语义。
 * 官方 ESM 模块以 mock 边界隔离，只测本仓编排逻辑。
 */

import {
  createExtDocumentSaveServiceOverride,
  installIdeDocumentSaveWriter,
  notifyIdeDocumentDirtyChanged,
  notifyIdeDocumentSaved,
  resetExtDocumentSaveBridgeForTest,
  runIdeWillSaveParticipants,
} from '../../../../../../agent-chat/src/extensions/extDocumentSaveBridge';
import type { IdeSaveModelLike, SaveParticipantLike } from '../../../../../../agent-chat/src/utils/saveParticipantChain';

/** 与桥实现同口径的服务标识串（官方 createDecorator 字面串） */
const KEY = 'textFileService';
/** URI 形状（mock 返回值） */
type TestUri = { toString(): string; fsPath: string; path: string; scheme: string };
/** 保存事件载荷 */
type SaveEvent = { model: { resource: { toString(): string } } };
/** 脏事件载荷 */
type DirtyEvent = { resource: { toString(): string }; isDirty(): boolean };
/** 桥装配面 */
type BridgeService = {
  files: {
    onDidSave: (l: (e: unknown) => void) => unknown;
    onDidChangeDirty: (l: (e: unknown) => void) => unknown;
    addSaveParticipant: (p: SaveParticipantLike<IdeSaveModelLike, { reason: number }>) => { dispose(): void };
    runSaveParticipants: (
      m: IdeSaveModelLike,
      c: { reason: number },
      p: { report(v: { message?: string }): void },
      t: { isCancellationRequested: boolean }
    ) => Promise<void>;
  };
  save: (resource: unknown, options?: { reason?: number }) => Promise<unknown>;
};

/** URI mock：记录原始串并提供 fsPath/scheme */
function mockUri(raw: string): TestUri {
  const isDrivePath = /^[A-Za-z]:[\\/]/.test(raw);
  const schemeMatch = /^([A-Za-z][A-Za-z0-9+.-]*):/.exec(raw);
  const scheme = isDrivePath ? 'file' : raw.includes('://') ? raw.slice(0, raw.indexOf('://')) : schemeMatch?.[1] ?? 'file';
  const stripped = raw.replace(/^file:\/\/\/([A-Za-z]:\/)/, '$1').replace(/^file:\/\/\//, '').replace(/^file:\/\//, '');
  return { toString: () => raw, fsPath: stripped, path: stripped, scheme };
}

/** 官方 URI 边界 mock */
jest.mock('@codingame/monaco-vscode-api/vscode/vs/base/common/uri', () => ({
  URI: { file: (path: string) => mockUri(path), parse: (raw: string) => mockUri(raw) },
}));

/** 事件工具 mock：惰性构造的轻量 Emitter */
jest.mock('@codingame/monaco-vscode-api/vscode/vs/base/common/event', () => {
  class MockEmitter {
    listeners: Array<(e: unknown) => void> = [];
    event = (listener: (e: unknown) => void) => { this.listeners.push(listener); return { dispose: () => { this.listeners = this.listeners.filter((l) => l !== listener); } }; };
    fire(e: unknown) { this.listeners.forEach((l) => l(e)); }
  }
  return { Emitter: MockEmitter, Event: { None: { dispose: () => undefined } } };
});

/** 当前模型（null 表示模型服务未就绪/无模型） */
let currentModel: { isForSimpleWidget: boolean; isTooLargeForSyncing(): boolean; getValue(): string; pushStackElement(): void } | null = null;
/** 当前桥实例引用 */
let currentBridgeService: unknown = null;

/** 官方 api 边界 mock：服务定位与 StandaloneServices 均返回当前装配对象 */
jest.mock('@codingame/monaco-vscode-api', () => ({
  getService: async () => currentBridgeService,
  StandaloneServices: { get: () => ({ getModel: () => currentModel }) },
}));

/** 模型服务装饰器 mock（仅需标识对象） */
jest.mock('@codingame/monaco-vscode-api/vscode/vs/editor/common/services/model.service', () => ({
  IModelService: 'IModelService',
}));

/** 可参与并计数的最小参与者 */
function makeParticipant(onParticipate?: (model: IdeSaveModelLike) => void): {
  participant: SaveParticipantLike<IdeSaveModelLike, { reason: number }>;
  count(): number;
} {
  let calls = 0;
  return {
    participant: { async participate(model) { calls += 1; onParticipate?.(model); } },
    count: () => calls,
  };
}

describe('extDocumentSaveBridge 事件源行为面', () => {
  let savedEvents: SaveEvent[] = [];
  let dirtyEvents: DirtyEvent[] = [];
  let service: BridgeService;

  beforeEach(() => {
    resetExtDocumentSaveBridgeForTest();
    currentModel = null;
    savedEvents = [];
    dirtyEvents = [];
    service = createExtDocumentSaveServiceOverride()[KEY] as BridgeService;
    currentBridgeService = service;
    service.files.onDidSave((e) => savedEvents.push(e as SaveEvent));
    service.files.onDidChangeDirty((e) => dirtyEvents.push(e as DirtyEvent));
  });

  it('服务覆盖以官方服务标识注册桥实例', () => {
    const value = createExtDocumentSaveServiceOverride()[KEY];
    expect(typeof (value as { markSaved?: unknown }).markSaved).toBe('function');
  });

  it('重复生成覆盖返回同一单例（事件源唯一）', () => {
    expect(createExtDocumentSaveServiceOverride()[KEY]).toBe(createExtDocumentSaveServiceOverride()[KEY]);
  });

  it('保存通知未装配时静默跳过（不抛错）', async () => {
    resetExtDocumentSaveBridgeForTest();
    await expect(notifyIdeDocumentSaved('file:///a.ts')).resolves.toBeUndefined();
  });

  it('脏状态通知未装配时静默跳过（不抛错）', async () => {
    resetExtDocumentSaveBridgeForTest();
    await expect(notifyIdeDocumentDirtyChanged('file:///a.ts', true)).resolves.toBeUndefined();
  });

  it('脏 → 保存链广播 didSave 并清脏', async () => {
    await notifyIdeDocumentDirtyChanged('D:/work/a.ts', true);
    expect(dirtyEvents).toHaveLength(1);
    expect(dirtyEvents[0].isDirty()).toBe(true);
    await notifyIdeDocumentSaved('D:/work/a.ts');
    expect(savedEvents).toHaveLength(1);
    expect(savedEvents[0].model.resource.toString()).toBe('D:/work/a.ts');
  });

  it('重复同值脏状态不重复广播（差分语义）', async () => {
    await notifyIdeDocumentDirtyChanged('D:/b.ts', true);
    await notifyIdeDocumentDirtyChanged('D:/b.ts', true);
    expect(dirtyEvents).toHaveLength(1);
  });
});

describe('extDocumentSaveBridge 参与链与 save', () => {
  let service: BridgeService;
  let writes: Array<{ absPath: string; content: string }>;

  beforeEach(() => {
    resetExtDocumentSaveBridgeForTest();
    currentModel = { isForSimpleWidget: false, isTooLargeForSyncing: () => false, getValue: () => 'base', pushStackElement: () => undefined };
    service = createExtDocumentSaveServiceOverride()[KEY] as BridgeService;
    currentBridgeService = service;
    writes = [];
    installIdeDocumentSaveWriter({
      writeFile: async (absPath, content) => {
        writes.push({ absPath, content });
        return true;
      },
    });
  });

  /** 构造参与的模型对象 */
  function modelLike(): IdeSaveModelLike {
    return {
      resource: mockUri('D:/w/a.ts'),
      textEditorModel: { isForSimpleWidget: false, isTooLargeForSyncing: () => false, getValue: () => 'base', pushStackElement: () => undefined },
      isDirty: () => true,
      createSnapshot: () => ({ read: () => null }),
    };
  }

  it('addSaveParticipant 返回可释放句柄，释放后不再参与', async () => {
    const { participant, count } = makeParticipant();
    const handle = service.files.addSaveParticipant(participant);
    const run = () => service.files.runSaveParticipants(modelLike(), { reason: 1 }, { report: () => undefined }, { isCancellationRequested: false });
    await run();
    expect(count()).toBe(1);
    handle.dispose();
    await run();
    expect(count()).toBe(1);
  });

  it('runSaveParticipants 顺序执行且单参与者异常隔离', async () => {
    const order: string[] = [];
    const bad: SaveParticipantLike<IdeSaveModelLike, { reason: number }> = {
      async participate() { order.push('bad'); throw new Error('boom'); },
    };
    const good: SaveParticipantLike<IdeSaveModelLike, { reason: number }> = {
      async participate() { order.push('good'); },
    };
    service.files.addSaveParticipant(bad);
    service.files.addSaveParticipant(good);
    await expect(
      service.files.runSaveParticipants(modelLike(), { reason: 1 }, { report: () => undefined }, { isCancellationRequested: false })
    ).resolves.toBeUndefined();
    expect(order).toEqual(['bad', 'good']);
  });

  it('save 先跑参与链再落盘参与后的内容并广播 didSave', async () => {
    const modified: SaveParticipantLike<IdeSaveModelLike, { reason: number }> = {
      async participate(model) { model.textEditorModel.getValue = () => 'modified'; },
    };
    service.files.addSaveParticipant(modified);
    const saved: unknown[] = [];
    service.files.onDidSave((e) => saved.push(e));
    await expect(service.save(mockUri('D:/w/a.ts'))).resolves.toBeTruthy();
    expect(writes).toEqual([{ absPath: 'D:/w/a.ts', content: 'modified' }]);
    expect(saved).toHaveLength(1);
  });

  it('save 写盘失败返回 undefined（官方 save 语义）', async () => {
    installIdeDocumentSaveWriter({ writeFile: async () => false });
    await expect(service.save(mockUri('D:/w/a.ts'))).resolves.toBeUndefined();
  });

  it('未装配写盘依赖时 save 返回 undefined', async () => {
    resetExtDocumentSaveBridgeForTest();
    const bare = createExtDocumentSaveServiceOverride()[KEY] as BridgeService;
    currentBridgeService = bare;
    await expect(bare.save(mockUri('D:/w/a.ts'))).resolves.toBeUndefined();
  });

  it('非 file 资源不走落盘（untitled 等）', async () => {
    await expect(service.save(mockUri('untitled:Untitled-1'))).resolves.toBeUndefined();
    expect(writes).toHaveLength(0);
  });

  it('无 monaco 模型时 save 仍跑参与链但不写盘（无内容真相源）', async () => {
    currentModel = null;
    const { participant, count } = makeParticipant();
    service.files.addSaveParticipant(participant);
    await expect(service.save(mockUri('D:/w/a.ts'))).resolves.toBeUndefined();
    expect(count()).toBe(1);
    expect(writes).toHaveLength(0);
  });

  it('runIdeWillSaveParticipants 有模型时触发参与链', async () => {
    const { participant, count } = makeParticipant();
    service.files.addSaveParticipant(participant);
    await runIdeWillSaveParticipants('D:/w/a.ts');
    expect(count()).toBe(1);
  });

  it('runIdeWillSaveParticipants 无模型时跳过参与链', async () => {
    currentModel = null;
    const { participant, count } = makeParticipant();
    service.files.addSaveParticipant(participant);
    await runIdeWillSaveParticipants('D:/w/a.ts');
    expect(count()).toBe(0);
  });
});
