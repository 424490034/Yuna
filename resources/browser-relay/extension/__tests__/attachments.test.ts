/**
 * @jest-environment node
 */
// info 调试器附加共享：同一标签多次 attach 只附加一次，最后一个 detach 才真正分离

import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

/** 附加共享模块接口 */
interface Attachments {
  attachTab: (tabId: number, attach: () => Promise<void>) => Promise<void>;
  detachTab: (tabId: number, detach: () => Promise<void>) => Promise<void>;
  releaseLink: () => void;
  attachmentEnded: (tabId: number) => boolean;
}

/** 在隔离上下文加载 attachments.js 并返回模块 */
function loadAttachments(): Attachments {
  const file = path.join(__dirname, '..', 'worker', 'attachments.js');
  const code = readFileSync(file, 'utf8');
  const context: Record<string, unknown> = { console };
  context.globalThis = context;
  context.self = context;
  vm.createContext(context);
  vm.runInContext(code, context, { filename: file });
  const relay = context.YunaRelay as { attachments: Attachments };
  return relay.attachments;
}

describe('browser-relay 调试器附加共享', () => {
  it('同一标签重复 attach 只真正附加一次，重复 detach 只在最后分离一次', async () => {
    const module = loadAttachments();
    const attach = jest.fn(async () => undefined);
    const detach = jest.fn(async () => undefined);

    await module.attachTab(1, attach);
    await module.attachTab(1, attach);
    expect(attach).toHaveBeenCalledTimes(1);

    await module.detachTab(1, detach);
    expect(detach).not.toHaveBeenCalled();
    await module.detachTab(1, detach);
    expect(detach).toHaveBeenCalledTimes(1);
  });

  it('attach 报「已附加」时接管现有附加而不失败', async () => {
    const module = loadAttachments();
    const attach = jest.fn(async () => {
      throw new Error('Another debugger is already attached to the tab.');
    });
    const detach = jest.fn(async () => undefined);

    await expect(module.attachTab(2, attach)).resolves.toBeUndefined();
    await module.detachTab(2, detach);
    expect(detach).toHaveBeenCalledTimes(1);
  });

  it('非「已附加」错误原样抛出', async () => {
    const module = loadAttachments();
    const attach = jest.fn(async () => {
      throw new Error('Cannot attach to this target.');
    });
    await expect(module.attachTab(3, attach)).rejects.toThrow('Cannot attach');
  });

  it('attachmentEnded 区分 relay 主动分离并清空持有', async () => {
    const module = loadAttachments();
    await module.attachTab(4, async () => undefined);
    await module.detachTab(4, async () => undefined);
    expect(module.attachmentEnded(4)).toBe(true);
    // info 外部 detach（非 relay 发起）返回 false
    await module.attachTab(5, async () => undefined);
    expect(module.attachmentEnded(5)).toBe(false);
  });

  it('releaseLink 清空持有，后续 attach 重新附加', async () => {
    const module = loadAttachments();
    const attach = jest.fn(async () => undefined);
    await module.attachTab(6, attach);
    module.releaseLink();
    await module.attachTab(6, attach);
    expect(attach).toHaveBeenCalledTimes(2);
  });
});
