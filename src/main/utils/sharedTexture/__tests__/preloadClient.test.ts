/**
 * @jest-environment node
 */
/**
 * 渲染层 preload 共享纹理桥测试：传输解析、导入失败回报、租约消费与释放回报。
 */
import type { SharedTextureLease } from '../types';

/** finishTransferSharedTexture 模拟实现 */
const mockFinish = jest.fn();
/** importSharedTexture 占位（preloadClient 仅使用 subtle.finishTransfer） */
const mockImport = jest.fn();

jest.mock('electron', () => ({
  sharedTexture: {
    subtle: {
      finishTransferSharedTexture: (...args: unknown[]) => mockFinish(...args),
      importSharedTexture: (...args: unknown[]) => mockImport(...args),
    },
  },
}));

import { createSharedTextureClientExport, type SharedTextureRendererIpc } from '../preloadClient';

/** 构造 ipc 替身 */
function makeIpc(): {
  ipc: SharedTextureRendererIpc;
  sent: Array<{ channel: string; args: unknown[] }>;
  emit: (channel: string, value: unknown) => void;
} {
  const listeners = new Map<string, Array<(event: unknown, value: unknown) => void>>();
  const sent: Array<{ channel: string; args: unknown[] }> = [];
  return {
    ipc: {
      on: (channel, listener) => {
        const list = listeners.get(channel) ?? [];
        list.push(listener);
        listeners.set(channel, list);
      },
      send: (channel, ...args) => {
        sent.push({ channel, args });
      },
    },
    sent,
    emit: (channel, value) => {
      for (const listener of listeners.get(channel) ?? []) {
        listener({}, value);
      }
    },
  };
}

/** 合法传输数据 */
const VALID_TRANSFER = {
  transfer: 'transfer',
  syncToken: 'sync',
  pixelFormat: 'bgra',
  timestamp: 123,
  codedSize: { width: 10, height: 20 },
  visibleRect: { x: 0, y: 0, width: 10, height: 20 },
};

/** 构造纹理导入替身 */
function makeImported(): {
  getFrameCreationSyncToken: jest.Mock;
  getVideoFrame: jest.Mock;
  release: jest.Mock;
} {
  return {
    getFrameCreationSyncToken: jest.fn(() => ({ syncToken: 'sync-token' })),
    getVideoFrame: jest.fn(() => ({ close: jest.fn() })),
    release: jest.fn((callback?: () => void) => {
      callback?.();
    }),
  };
}

beforeEach(() => {
  mockFinish.mockReset();
  mockImport.mockReset();
});

describe('createSharedTextureClientExport', () => {
  it('无消费者或非法传输时回报错误', () => {
    const { ipc, sent, emit } = makeIpc();
    createSharedTextureClientExport(ipc);
    emit('dsh-shared-texture', { id: 1, transfer: VALID_TRANSFER, metadata: '' });
    emit('dsh-shared-texture', { id: 2, transfer: { broken: true }, metadata: '' });
    emit('dsh-shared-texture', { id: 3, transfer: VALID_TRANSFER, metadata: '{bad' });
    expect(sent).toHaveLength(3);
    expect(sent[0]).toEqual({ channel: 'dsh-shared-texture-imported', args: [1, { error: expect.any(String) }] });
    expect(sent[1]).toEqual({ channel: 'dsh-shared-texture-imported', args: [2, { error: expect.any(String) }] });
    expect(sent[2]).toEqual({ channel: 'dsh-shared-texture-imported', args: [3, { error: expect.any(String) }] });
  });

  it('导入成功投递租约，释放后关闭帧并回报 released', () => {
    const { ipc, sent, emit } = makeIpc();
    const client = createSharedTextureClientExport(ipc);
    const imported = makeImported();
    mockFinish.mockReturnValue(imported);
    const leases: SharedTextureLease[] = [];
    const dispose = client.onFrame((lease) => {
      leases.push(lease);
    });
    expect(() => client.onFrame(() => undefined)).toThrow('已有消费者');
    emit('dsh-shared-texture', { id: 5, transfer: VALID_TRANSFER, metadata: '{"k":1}' });
    expect(mockFinish).toHaveBeenCalledWith(expect.objectContaining({ transfer: 'transfer' }));
    expect(sent[0]).toEqual({
      channel: 'dsh-shared-texture-imported',
      args: [5, { syncToken: 'sync-token' }],
    });
    expect(leases).toHaveLength(1);
    expect(leases[0].metadata).toEqual({ k: 1 });
    leases[0].release();
    leases[0].release();
    expect(imported.release).toHaveBeenCalledTimes(1);
    expect(sent[1]).toEqual({ channel: 'dsh-shared-texture-released', args: [5] });
    dispose();
  });

  it('导入阶段抛错回报错误，导入后取帧失败归还引用', () => {
    const { ipc, sent, emit } = makeIpc();
    const client = createSharedTextureClientExport(ipc);
    client.onFrame(() => undefined);
    mockFinish.mockImplementationOnce(() => {
      throw new Error('finish 失败');
    });
    emit('dsh-shared-texture', { id: 6, transfer: VALID_TRANSFER, metadata: '' });
    expect(sent[0]).toEqual({
      channel: 'dsh-shared-texture-imported',
      args: [6, { error: 'finish 失败' }],
    });
    const imported = makeImported();
    imported.getVideoFrame.mockImplementationOnce(() => {
      throw new Error('取帧失败');
    });
    mockFinish.mockReturnValueOnce(imported);
    expect(() => emit('dsh-shared-texture', { id: 7, transfer: VALID_TRANSFER, metadata: '' })).toThrow('取帧失败');
    expect(imported.release).toHaveBeenCalledTimes(1);
    expect(sent[sent.length - 1]).toEqual({ channel: 'dsh-shared-texture-released', args: [7] });
  });

  it('缺少编号的传输被忽略', () => {
    const { ipc, sent, emit } = makeIpc();
    const client = createSharedTextureClientExport(ipc);
    client.onFrame(() => undefined);
    emit('dsh-shared-texture', { transfer: VALID_TRANSFER, metadata: '' });
    expect(sent).toHaveLength(0);
    expect(mockFinish).not.toHaveBeenCalled();
  });
});
