/**
 * @jest-environment node
 */
/**
 * 共享纹理传输结算测试：投递成功、导入失败、早于投递的释放、文档失效与发送抛错。
 */
import type { WebFrameMain } from 'electron';
import { sendSharedTexture } from '../transfer';
import type { SentSharedTextureSettlement } from '../types';

/** 测试用导入替身 */
function makeImported(throwOnTransfer = false): {
  startTransferSharedTexture: () => Electron.SharedTextureTransfer;
} {
  return {
    startTransferSharedTexture: () => {
      if (throwOnTransfer) {
        throw new Error('转移失败');
      }
      return { transfer: 'transfer-1' } as unknown as Electron.SharedTextureTransfer;
    },
  };
}

/** 构造可记录发送的渲染帧替身 */
function makeFrame(): { frame: WebFrameMain; sent: Array<{ channel: string; message: unknown }> } {
  const sent: Array<{ channel: string; message: unknown }> = [];
  const frame = {
    send: (channel: string, message: unknown) => {
      sent.push({ channel, message });
    },
  } as unknown as WebFrameMain;
  return { frame, sent };
}

/** 等待微任务队列清空 */
async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe('sendSharedTexture', () => {
  it('发送后同步令牌解析投递成功，释放后结算 released', async () => {
    const { frame, sent } = makeFrame();
    const settlements: SentSharedTextureSettlement[] = [];
    const sentTexture = sendSharedTexture(frame, 7, makeImported(), '{"a":1}', (settlement) => {
      settlements.push(settlement);
    });
    expect(sent).toHaveLength(1);
    expect(sent[0].channel).toBe('dsh-shared-texture');
    sentTexture.imported({ syncToken: 'sync-1' } as Electron.SharedTextureSyncToken);
    await expect(sentTexture.delivered).resolves.toBeUndefined();
    sentTexture.released();
    expect(settlements).toEqual(['released']);
  });

  it('导入失败按 invalidated 或 released 结算并拒绝投递', async () => {
    const { frame } = makeFrame();
    const settlements: SentSharedTextureSettlement[] = [];
    const sentTexture = sendSharedTexture(frame, 8, makeImported(), '', (settlement) => {
      settlements.push(settlement);
    });
    sentTexture.imported({ error: '导入错误', invalidated: true });
    await expect(sentTexture.delivered).rejects.toThrow('导入错误');
    expect(settlements).toEqual(['invalidated']);
    // 重复回报不再次结算
    sentTexture.released();
    expect(settlements).toEqual(['invalidated']);
  });

  it('导入回报前释放视为投递成功并结算 released', async () => {
    const { frame } = makeFrame();
    const settlements: SentSharedTextureSettlement[] = [];
    const sentTexture = sendSharedTexture(frame, 9, makeImported(), '', (settlement) => {
      settlements.push(settlement);
    });
    sentTexture.released();
    await expect(sentTexture.delivered).resolves.toBeUndefined();
    expect(settlements).toEqual(['released']);
  });

  it('abandon 结算 invalidated 并拒绝未应答投递', async () => {
    const { frame } = makeFrame();
    const settlements: SentSharedTextureSettlement[] = [];
    const sentTexture = sendSharedTexture(frame, 10, makeImported(), '', (settlement) => {
      settlements.push(settlement);
    });
    sentTexture.abandon();
    await expect(sentTexture.delivered).rejects.toThrow('已关闭');
    expect(settlements).toEqual(['invalidated']);
  });

  it('发送抛错时同步结算 released 并拒绝投递', async () => {
    const frame = {
      send: () => {
        throw new Error('帧已销毁');
      },
    } as unknown as WebFrameMain;
    const settlements: SentSharedTextureSettlement[] = [];
    const sentTexture = sendSharedTexture(frame, 11, makeImported(), '', (settlement) => {
      settlements.push(settlement);
    });
    await expect(sentTexture.delivered).rejects.toThrow('帧已销毁');
    expect(settlements).toEqual(['released']);
  });

  it('转移对象创建失败时同样结算 released', async () => {
    const { frame, sent } = makeFrame();
    const settlements: SentSharedTextureSettlement[] = [];
    const sentTexture = sendSharedTexture(frame, 12, makeImported(true), '', (settlement) => {
      settlements.push(settlement);
    });
    await flush();
    await expect(sentTexture.delivered).rejects.toThrow('转移失败');
    expect(settlements).toEqual(['released']);
    expect(sent).toHaveLength(0);
  });
});
