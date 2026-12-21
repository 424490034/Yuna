/**
 * Adventure 共享纯逻辑测试：状态变化、树遍历与变更合并。
 */
import {
  ADVENTURE_FORMAT,
  applyChange,
  applyStateChanges,
  childrenOf,
  descendantsOf,
  diffState,
  emptyState,
  metaOf,
  noChanges,
  pathTo,
  type Adventure,
  type AdventureNode,
} from '../adventure';

// 构造节点
function node(id: string, parentId: string | null, createdAt: number): AdventureNode {
  return {
    id,
    parentId,
    input: parentId === null ? { kind: 'start' } : { kind: 'action', text: id },
    text: id,
    choices: [],
    ended: false,
    changes: noChanges(),
    state: emptyState(),
    edited: false,
    rev: 1,
    createdAt,
  };
}

// 构造冒险
function adventure(): Adventure {
  const root = node('root', null, 1);
  const a = node('a', 'root', 2);
  const b = node('b', 'a', 3);
  return {
    format: ADVENTURE_FORMAT,
    id: 'adv-1',
    setup: {
      title: 'T',
      genre: '',
      premise: '',
      character: '',
      tone: '',
      length: 'medium',
      choiceCount: 3,
      modelId: null,
      temperature: null,
    },
    nodes: { root, a, b },
    rootId: 'root',
    currentId: 'b',
    rev: 1,
    createdAt: 1,
    updatedAt: 1,
  };
}

describe('adventure shared', () => {
  it('应用状态变化并按不区分大小写合并', () => {
    const base = {
      inventory: ['Rusty Key'],
      stats: { Health: 8 },
      flags: ['met'],
    };
    const next = applyStateChanges(base, {
      addItems: ['rusty key', 'rope'],
      removeItems: [],
      setStats: [
        { name: 'health', value: 5 },
        { name: 'Gold', value: 3 },
      ],
      removeStats: [],
      addFlags: [],
      removeFlags: ['MET'],
    });
    expect(next).toEqual({
      inventory: ['Rusty Key', 'rope'],
      stats: { Health: 5, Gold: 3 },
      flags: [],
    });
    expect(diffState(base, next)).toEqual({
      addItems: ['rope'],
      removeItems: [],
      setStats: [
        { name: 'Health', value: 5 },
        { name: 'Gold', value: 3 },
      ],
      removeStats: [],
      addFlags: [],
      removeFlags: ['met'],
    });
  });

  it('遍历路径、子节点与后代，并合并变更', () => {
    const adv = adventure();
    expect(childrenOf(adv, 'root').map((n) => n.id)).toEqual(['a']);
    expect(pathTo(adv, 'b').map((n) => n.id)).toEqual(['root', 'a', 'b']);
    expect(descendantsOf(adv, 'root')).toEqual(['a', 'b']);
    expect(metaOf(adv)).toMatchObject({ nodeCount: 3, depth: 3, ended: false });
    const changed = applyChange(adv, {
      id: 'adv-1',
      rev: 2,
      removedIds: ['b'],
      currentId: 'a',
      nodes: [{ ...node('c', 'a', 4), text: 'new' }],
    });
    expect(changed.rev).toBe(2);
    expect(Object.keys(changed.nodes).sort()).toEqual(['a', 'c', 'root']);
    expect(changed.currentId).toBe('a');
    expect(applyChange(adv, { id: 'other', rev: 2 })).toBe(adv);
  });
});
