// info 无工作区产物内存溢出单测：阈值、全文保留、头尾截断、幂等与并发编号

import { ARTIFACT_TRUNCATED_NOTICE } from '../artifactOverflowCore';
import { createInMemoryShellSpillWriter } from '../inMemoryArtifactSpill';
import { InMemoryArtifactStore } from '../inMemoryArtifactStore';

describe('createInMemoryShellSpillWriter', () => {
  it('未超阈值不保留内存产物', () => {
    const store = new InMemoryArtifactStore();
    const writer = createInMemoryShellSpillWriter({ sessionId: 's', thresholdBytes: 100, store });
    writer.append(Buffer.from('short output', 'utf8'));

    const result = writer.finalize();

    expect(result.spilled).toBe(false);
    expect(result.logRelPath).toBe('');
    expect(store.listIds('s')).toEqual([]);
  });

  it('超阈值保留全文并以 artifact://<编号> 广告位置', () => {
    const store = new InMemoryArtifactStore();
    const writer = createInMemoryShellSpillWriter({ sessionId: 's', thresholdBytes: 10, store });
    writer.append(Buffer.from('hello world', 'utf8'));

    const result = writer.finalize();

    expect(result.spilled).toBe(true);
    expect(result.inMemory).toBe(true);
    expect(result.logRelPath).toBe('artifact://1');
    expect(store.get('s', '1')?.content).toBe('hello world');
    expect(store.get('s', '1')?.truncated).toBe(false);
  });

  it('超过单条上限时保留头窗口与滚动尾部并上报裁剪字节', () => {
    const store = new InMemoryArtifactStore();
    const capping = { maxBytes: 120, headBytes: 30 };
    const noticeBytes = Buffer.byteLength(ARTIFACT_TRUNCATED_NOTICE, 'utf8');
    const tailKeep = capping.maxBytes - capping.headBytes - noticeBytes;
    const writer = createInMemoryShellSpillWriter({ sessionId: 's', thresholdBytes: 10, capping, store });
    writer.append(Buffer.from('A'.repeat(40), 'utf8'));
    writer.append(Buffer.from('B'.repeat(200), 'utf8'));

    const result = writer.finalize();
    const entry = store.get('s', '1');

    expect(result.spilled).toBe(true);
    expect(result.totalBytes).toBe(240);
    expect(result.elidedBytes).toBe(240 - capping.headBytes - tailKeep);
    expect(entry?.truncated).toBe(true);
    expect(entry?.elidedBytes).toBe(result.elidedBytes);
    expect(entry?.content.startsWith('A'.repeat(capping.headBytes))).toBe(true);
    expect(entry?.content).toContain(ARTIFACT_TRUNCATED_NOTICE);
    expect(entry?.content.endsWith('B'.repeat(tailKeep))).toBe(true);
  });

  it('finalize 幂等且结束后追加不再生效', () => {
    const store = new InMemoryArtifactStore();
    const writer = createInMemoryShellSpillWriter({ sessionId: 's', thresholdBytes: 10, store });
    writer.append(Buffer.from('hello world', 'utf8'));

    const first = writer.finalize();
    writer.append(Buffer.from('late chunk', 'utf8'));
    const second = writer.finalize();

    expect(second).toEqual(first);
    expect(store.get('s', '1')?.content).toBe('hello world');
  });

  it('同会话并发创建写入器编号不重复', () => {
    const store = new InMemoryArtifactStore();
    const first = createInMemoryShellSpillWriter({ sessionId: 's', thresholdBytes: 10, store });
    const second = createInMemoryShellSpillWriter({ sessionId: 's', thresholdBytes: 10, store });
    first.append(Buffer.from('first output', 'utf8'));
    second.append(Buffer.from('second output', 'utf8'));

    const firstResult = first.finalize();
    const secondResult = second.finalize();

    expect(firstResult.logRelPath).toBe('artifact://1');
    expect(secondResult.logRelPath).toBe('artifact://2');
    expect(store.get('s', '1')?.content).toBe('first output');
    expect(store.get('s', '2')?.content).toBe('second output');
  });

  it('分块追加跨头尾窗口边界时内容与裁剪字节仍正确', () => {
    const store = new InMemoryArtifactStore();
    const capping = { maxBytes: 200, headBytes: 80 };
    const noticeBytes = Buffer.byteLength(ARTIFACT_TRUNCATED_NOTICE, 'utf8');
    const tailKeep = capping.maxBytes - capping.headBytes - noticeBytes;
    const writer = createInMemoryShellSpillWriter({ sessionId: 's', thresholdBytes: 10, capping, store });
    // info 逐块写入，覆盖头窗口填满、尾部滚动与环形丢弃
    for (let index = 0; index < 50; index += 1) {
      writer.append(Buffer.from(String.fromCharCode(65 + (index % 26)).repeat(10), 'utf8'));
    }

    const result = writer.finalize();
    const entry = store.get('s', '1');

    expect(result.totalBytes).toBe(500);
    expect(entry?.truncated).toBe(true);
    expect(entry?.bytes).toBe(capping.maxBytes);
    expect(entry?.elidedBytes).toBe(500 - capping.headBytes - tailKeep);
    expect(entry?.content).toContain(ARTIFACT_TRUNCATED_NOTICE);
  });

  it('单块远超上限时只保留头窗口与末尾窗口', () => {
    const store = new InMemoryArtifactStore();
    const capping = { maxBytes: 120, headBytes: 30 };
    const writer = createInMemoryShellSpillWriter({ sessionId: 's', thresholdBytes: 10, capping, store });
    writer.append(Buffer.from('A'.repeat(30) + 'B'.repeat(10_000), 'utf8'));

    const result = writer.finalize();
    const entry = store.get('s', '1');

    expect(result.totalBytes).toBe(10_030);
    expect(entry?.truncated).toBe(true);
    expect(entry?.bytes).toBeLessThanOrEqual(capping.maxBytes);
    expect(entry?.content.startsWith('A'.repeat(30))).toBe(true);
    expect(entry?.content.endsWith('B')).toBe(true);
  });

  it('会话清理后在途写入被丢弃，编号重新分配', () => {
    const store = new InMemoryArtifactStore();
    const stale = createInMemoryShellSpillWriter({ sessionId: 's', thresholdBytes: 10, store });
    stale.append(Buffer.from('stale output', 'utf8'));
    store.clearSession('s');

    const staleResult = stale.finalize();
    expect(staleResult.spilled).toBe(true);
    expect(store.get('s', '1')).toBeUndefined();

    const fresh = createInMemoryShellSpillWriter({ sessionId: 's', thresholdBytes: 10, store });
    fresh.append(Buffer.from('fresh output', 'utf8'));
    expect(fresh.finalize().logRelPath).toBe('artifact://1');
    expect(store.get('s', '1')?.content).toBe('fresh output');
  });
});
