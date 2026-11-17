/**
 * 文档保存桥测试：覆盖生成、事件源行为面、差分语义与快照清理。
 * 官方 ESM 模块以 mock 边界隔离（与同目录诊断桥测试同范式），只测本仓编排逻辑。
 */

import {
  createExtDocumentSaveServiceOverride,
  forgetIdeDocumentState,
  notifyIdeDocumentDirtyChanged,
  notifyIdeDocumentSaved,
  resetExtDocumentSaveBridgeForTest,
} from '../extDocumentSaveBridge';

/** 与桥实现同口径的服务标识串（官方 createDecorator 字面串） */
const TEXT_FILE_SERVICE_OVERRIDE_KEY = 'textFileService';

/** 官方 ESM 边界 mock：URI 直通（路径串即资源标识） */
jest.mock('@codingame/monaco-vscode-api/vscode/vs/base/common/uri', () => ({
  URI: {
    file: (path: string) => ({ toString: () => path, fsPath: path }),
  },
}));

/** 事件工具 mock：惰性构造的轻量 Emitter（jest.mock 工厂被提升，禁止引用外部 const） */
jest.mock('@codingame/monaco-vscode-api/vscode/vs/base/common/event', () => {
  class MockEmitter {
    listeners: Array<(e: unknown) => void> = [];
    event = (listener: (e: unknown) => void) => {
      this.listeners.push(listener);
      return {
        dispose: () => {
          this.listeners = this.listeners.filter((l) => l !== listener);
        },
      };
    };
    fire(e: unknown) {
      this.listeners.forEach((l) => l(e));
    }
  }
  return { Emitter: MockEmitter, Event: { None: { dispose: () => undefined } } };
});

/** 官方 api 边界 mock：SyncDescriptor 记录构造器、getService 惰性返回当前桥实例 */
jest.mock('@codingame/monaco-vscode-api', () => ({
  SyncDescriptor: class {
    ctor: unknown;
    constructor(ctor: unknown) {
      this.ctor = ctor;
    }
  },
  getService: async (id: unknown) => {
    expect(typeof id).toBe('string');
    return currentBridgeService;
  },
}));

/** 当前桥实例引用（describe 内装配后指向真实行为面） */
let currentBridgeService: {
  files: {
    onDidSave: (listener: (e: unknown) => void) => unknown;
    onDidChangeDirty: (listener: (e: unknown) => void) => unknown;
  };
  isDirty: (resource: { toString(): string }) => boolean;
} | null = null;

describe('extDocumentSaveBridge', () => {
  beforeEach(() => {
    resetExtDocumentSaveBridgeForTest();
    currentBridgeService = null;
  });

  it('服务覆盖以官方服务标识注册桥实例', () => {
    const override = createExtDocumentSaveServiceOverride();
    const value = override[TEXT_FILE_SERVICE_OVERRIDE_KEY];
    expect(value).toBeDefined();
    // 官方 StandaloneServices.get 对非 SyncDescriptor 值直接返回：注册值即事件源单例
    expect(typeof (value as { markSaved?: unknown }).markSaved).toBe('function');
  });

  it('重复生成覆盖返回同一单例（事件源唯一）', () => {
    const first = createExtDocumentSaveServiceOverride();
    const second = createExtDocumentSaveServiceOverride();
    expect(first[TEXT_FILE_SERVICE_OVERRIDE_KEY]).toBe(second[TEXT_FILE_SERVICE_OVERRIDE_KEY]);
  });

  it('保存通知未装配时静默跳过（不抛错）', async () => {
    await expect(notifyIdeDocumentSaved('file:///a.ts')).resolves.toBeUndefined();
  });

  it('脏状态通知未装配时静默跳过（不抛错）', async () => {
    await expect(notifyIdeDocumentDirtyChanged('file:///a.ts', true)).resolves.toBeUndefined();
  });

  it('快照清理未装配时静默跳过（不抛错）', () => {
    expect(() => forgetIdeDocumentState('file:///a.ts')).not.toThrow();
  });
});

describe('extDocumentSaveBridge 事件源行为面', () => {
  /** 保存事件记录 */
  let savedEvents: Array<{ model: { resource: { toString(): string } } }>;
  /** 脏状态事件记录 */
  let dirtyEvents: Array<{ resource: { toString(): string }; isDirty: boolean }>;

  beforeEach(async () => {
    resetExtDocumentSaveBridgeForTest();
    savedEvents = [];
    dirtyEvents = [];
    // 装配覆盖：桥单例同步创建，直接从覆盖注册表取事件源订阅
    const override = createExtDocumentSaveServiceOverride();
    const service = override[TEXT_FILE_SERVICE_OVERRIDE_KEY] as {
      files: {
        onDidSave: (listener: (e: unknown) => void) => unknown;
        onDidChangeDirty: (listener: (e: unknown) => void) => unknown;
      };
      isDirty: (resource: { toString(): string }) => boolean;
    };
    currentBridgeService = service;
    service.files.onDidSave((e) => savedEvents.push(e as { model: { resource: { toString(): string } } }));
    service.files.onDidChangeDirty((e) =>
      dirtyEvents.push(e as { resource: { toString(): string }; isDirty: boolean })
    );
  });

  it('脏 → 保存链广播 didSave 并清脏', async () => {
    await notifyIdeDocumentDirtyChanged('D:/work/a.ts', true);
    expect(dirtyEvents).toHaveLength(1);
    expect(dirtyEvents[0].isDirty).toBe(true);
    await notifyIdeDocumentSaved('D:/work/a.ts');
    expect(savedEvents).toHaveLength(1);
    expect(savedEvents[0].model.resource.toString()).toBe('D:/work/a.ts');
  });

  it('重复同值脏状态不重复广播（差分语义）', async () => {
    await notifyIdeDocumentDirtyChanged('D:/b.ts', true);
    await notifyIdeDocumentDirtyChanged('D:/b.ts', true);
    expect(dirtyEvents).toHaveLength(1);
  });

  it('快照清理后同文件重新置脏可再次广播', async () => {
    await notifyIdeDocumentDirtyChanged('D:/c.ts', true);
    forgetIdeDocumentState('D:/c.ts');
    await notifyIdeDocumentDirtyChanged('D:/c.ts', true);
    expect(dirtyEvents).toHaveLength(2);
  });
});
