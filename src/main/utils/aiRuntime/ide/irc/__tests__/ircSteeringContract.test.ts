/**
 * 父代理 steer 契约测试：锁定 parent→child 消息分包、来源标注与脱敏边界。
 */
import {
  IrcBridgeCore,
  formatParentIrcSteer,
  type IrcBridgeHost,
  type IrcQueuedRecord,
} from '../ircBridgeCore';

/** 品牌与来源追溯禁词（独立引擎品牌由边界正则判定，避免误伤普通单词） */
const BANNED_TERMS = [
  'oh-my-pi',
  'Oh My Pi',
  'cherry',
  'clawx',
  'omp://',
  '~/.omp',
  '对齐',
  '参照',
  '同步自',
  '移植自',
  '照搬',
  '摘自',
  '对标',
  '基准',
  '原版',
  '参考实现',
];

/** 断言正文不含品牌或来源追溯措辞 */
function expectCleanText(text: string): void {
  const lower = text.toLowerCase();
  for (const term of BANNED_TERMS) {
    expect(lower).not.toContain(term.toLowerCase());
  }
  expect(/(^|[^a-z])omp([^a-z]|$)/i.test(text)).toBe(false);
}

describe('formatParentIrcSteer', () => {
  it('保留中断包头与父代理 irc 分包', () => {
    const text = formatParentIrcSteer({ from: 'Parent', message: 'inspect auth flow' });
    expect(text.startsWith('[Wait interrupted by message]\n')).toBe(true);
    expect(text).toContain('<irc from="parent" agent="Parent">');
    expect(text).toContain('inspect auth flow');
    expect(text).toContain('</irc>');
  });

  it('子代理可直接读取父代理正文（原样保留，不改写不转义）', () => {
    const message = 'line one\n<tag>&value</tag>';
    expect(formatParentIrcSteer({ from: 'P', message })).toContain(message);
  });

  it('不含品牌与来源追溯措辞', () => {
    expectCleanText(formatParentIrcSteer({ from: 'Parent', message: 'do the task' }));
  });
});

describe('IrcBridgeCore 父代理 steer 投递', () => {
  /** 构造一条投递记录 */
  function makeRecord(): IrcQueuedRecord {
    return { id: 'm1', from: 'Parent', to: 'child', body: 'inspect auth', ts: 1 };
  }

  /** 构造 busy 宿主并捕获 steer / relay 记录 */
  function makeHost(): {
    host: IrcBridgeHost;
    steered: IrcQueuedRecord[];
    relayed: IrcQueuedRecord[];
  } {
    const steered: IrcQueuedRecord[] = [];
    const relayed: IrcQueuedRecord[] = [];
    return {
      steered,
      relayed,
      host: {
        isDisposed: () => false,
        isStreaming: () => true,
        planModeEnabled: () => false,
        steer: (record) => steered.push(record),
        appendMessage: () => undefined,
        wakeForIrc: () => undefined,
        relay: (record) => relayed.push(record),
      },
    };
  }

  it('busy 且来自父代理：steer 收到分包正文，relay 保留原文', async () => {
    const { host, steered, relayed } = makeHost();
    const bridge = new IrcBridgeCore(host);
    await bridge.deliver(makeRecord(), { fromParent: true });
    expect(steered).toHaveLength(1);
    expect(steered[0]?.body).toContain('[Wait interrupted by message]');
    expect(steered[0]?.body).toContain('<irc from="parent" agent="Parent">');
    expect(steered[0]?.body).toContain('inspect auth');
    expect(relayed[0]?.body).toBe('inspect auth');
  });
});
