/**
 * 分叉折叠判定核心单测
 *
 * 锁定视图层与构建器共享的唯一折叠语义：
 * 锚点定位、保留区切片、空摘要跳过、丢弃计数。
 */
import { decideBranchFold } from './branchFoldCore';

/** 构造最小消息项（仅携带 id，供折叠判定消费） */
interface FakeItem {
  id: string;
}

/** 构造条目序列 */
function itemsOf(...ids: string[]): FakeItem[] {
  return ids.map((id) => ({ id }));
}

describe('decideBranchFold · 锚点与保留区', () => {
  it('parentId 命中：保留分叉点及其之前，其后被弃', () => {
    const items = itemsOf('m1', 'm2', 'm3');
    const decision = decideBranchFold(items, { parentId: 'm1', summary: '分叉摘要' }, (item) => item.id);
    expect(decision.kept.map((item) => item.id)).toEqual(['m1']);
    expect(decision.dropped).toBe(2);
  });

  it('parentId 为 null：从根分叉，全部被弃', () => {
    const items = itemsOf('m1', 'm2');
    const decision = decideBranchFold(items, { parentId: null, summary: '分叉摘要' }, (item) => item.id);
    expect(decision.kept).toEqual([]);
    expect(decision.dropped).toBe(2);
  });

  it('parentId 未命中：全保留且不静默丢弃', () => {
    const items = itemsOf('m1', 'm2');
    const decision = decideBranchFold(items, { parentId: 'ghost', summary: '分叉摘要' }, (item) => item.id);
    expect(decision.kept.map((item) => item.id)).toEqual(['m1', 'm2']);
    expect(decision.dropped).toBe(0);
  });
});

describe('decideBranchFold · 摘要卡判定', () => {
  it('非空摘要生成卡片并携带丢弃与保留计数', () => {
    const items = itemsOf('m1', 'm2', 'm3');
    const decision = decideBranchFold(items, { parentId: 'm1', summary: '分叉摘要' }, (item) => item.id);
    expect(decision.card).toEqual({ compressedCount: 2, keptCount: 1 });
  });

  it('空摘要（含纯空白）跳过卡片', () => {
    const items = itemsOf('m1', 'm2');
    const blank = decideBranchFold(items, { parentId: 'm1', summary: '   ' }, (item) => item.id);
    expect(blank.card).toBeNull();
    expect(blank.kept.map((item) => item.id)).toEqual(['m1']);
  });

  it('未命中锚点且非空摘要仍生成卡片（零丢弃口径）', () => {
    const items = itemsOf('m1', 'm2');
    const decision = decideBranchFold(items, { parentId: 'ghost', summary: '摘要' }, (item) => item.id);
    expect(decision.card).toEqual({ compressedCount: 0, keptCount: 2 });
  });

  it('空输入：空摘要无卡片，非空摘要生成零计数卡片', () => {
    const empty: FakeItem[] = [];
    const blank = decideBranchFold(empty, { parentId: 'm1', summary: '' }, (item) => item.id);
    expect(blank.kept).toEqual([]);
    expect(blank.card).toBeNull();
    const withCard = decideBranchFold(empty, { parentId: 'm1', summary: '摘要' }, (item) => item.id);
    expect(withCard.card).toEqual({ compressedCount: 0, keptCount: 0 });
  });
});
