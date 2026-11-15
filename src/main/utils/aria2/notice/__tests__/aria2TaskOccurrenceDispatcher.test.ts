import type { Aria2TaskOccurrence } from '../../types/monitor';
import {
  Aria2TaskOccurrenceDispatcher,
  type Aria2TaskOccurrenceStore,
} from '../aria2TaskOccurrenceDispatcher';

/** 构造任务终态事件 */
const makeOccurrence = (
  occurrenceId: string,
): Aria2TaskOccurrence => ({
  occurrenceId,
  gid: 'g1',
  action: 'complete',
  status: 'complete',
  name: 'file.bin',
  detail: '',
  occurredAt: 1000,
  accuracy: 'exact',
  activityKind: 'download_completed',
  generation: 'gen-1',
  revision: 1,
  notification: {
    sourceKey: occurrenceId,
    category: 'task-complete',
    severity: 'info',
    title: '下载完成',
    body: '',
  },
  dailyField: 'completed',
  dispatchedAt: null,
});

describe('Aria2TaskOccurrenceDispatcher', () => {
  /** 存储桩 */
  let store: Aria2TaskOccurrenceStore;
  /** 待投递事件 */
  let pending: Aria2TaskOccurrence[];
  /** 已标记事件 */
  let marked: string[];

  beforeEach(() => {
    pending = [makeOccurrence('occ-1')];
    marked = [];
    store = {
      listUndispatchedTaskOccurrences: jest.fn(() => pending),
      markTaskOccurrenceDispatched: jest.fn((occurrenceId: string) => {
        marked.push(occurrenceId);
        pending = pending.filter(
          (item) => item.occurrenceId !== occurrenceId,
        );
        return true;
      }),
    };
  });

  it('所有消费者成功后标记已投递', async () => {
    const consumed: string[] = [];
    const dispatcher = new Aria2TaskOccurrenceDispatcher({
      getStore: () => store,
      consumers: [
        {
          name: 'activity',
          consume: (occurrence) => {
            consumed.push(`activity:${occurrence.occurrenceId}`);
          },
        },
        {
          name: 'notification',
          consume: (occurrence) => {
            consumed.push(`notification:${occurrence.occurrenceId}`);
          },
        },
      ],
    });

    await expect(dispatcher.dispatch(pending[0])).resolves.toBe(true);

    expect(consumed).toEqual([
      'activity:occ-1',
      'notification:occ-1',
    ]);
    expect(marked).toEqual(['occ-1']);
  });

  it('消费者失败时不标记，留待启动补偿', async () => {
    const dispatcher = new Aria2TaskOccurrenceDispatcher({
      getStore: () => store,
      consumers: [
        {
          name: 'activity',
          consume: () => {
            throw new Error('activity failed');
          },
        },
      ],
    });

    await expect(dispatcher.dispatch(pending[0])).resolves.toBe(false);

    expect(marked).toEqual([]);
  });

  it('启动补偿投递全部未完成事件', async () => {
    pending = [makeOccurrence('occ-1'), makeOccurrence('occ-2')];
    const consumed: string[] = [];
    const dispatcher = new Aria2TaskOccurrenceDispatcher({
      getStore: () => store,
      consumers: [
        {
          name: 'notification',
          consume: (occurrence) => {
            consumed.push(occurrence.occurrenceId);
          },
        },
      ],
    });

    await dispatcher.drain();

    expect(consumed).toEqual(['occ-1', 'occ-2']);
    expect(marked).toEqual(['occ-1', 'occ-2']);
  });

  it('没有消费者时保留事件不标记', async () => {
    const dispatcher = new Aria2TaskOccurrenceDispatcher({
      getStore: () => store,
      consumers: [],
    });

    await expect(dispatcher.dispatch(pending[0])).resolves.toBe(false);

    expect(marked).toEqual([]);
  });
});
