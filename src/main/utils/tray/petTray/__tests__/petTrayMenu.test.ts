import {
  buildPetTrayMenuItems,
  type PetTrayMenuNode,
} from '../menu';

/** 提取菜单项文案（去掉分隔项，便于顺序断言） */
const itemLabels = (nodes: PetTrayMenuNode[]): string[] =>
  nodes.flatMap((node) => (node.kind === 'item' ? [node.label] : []));

/** 提取动作 id（去掉分隔项） */
const itemIds = (nodes: PetTrayMenuNode[]): string[] =>
  nodes.flatMap((node) => (node.kind === 'item' ? [node.id] : []));

describe('buildPetTrayMenuItems', () => {
  it('未隐藏且未睡觉时首项为「隐藏桌宠」、睡觉项为「睡觉」', () => {
    const nodes = buildPetTrayMenuItems({ visible: true, sleeping: false });

    expect(itemLabels(nodes)).toEqual([
      '隐藏桌宠',
      '睡觉',
      '回到原位',
      '退出桌宠',
    ]);
    expect(itemIds(nodes)).toEqual(['toggleVisible', 'toggleSleep', 'home', 'quit']);
  });

  it('隐藏且睡觉时首项为「显示桌宠」、睡觉项为「起来」', () => {
    const nodes = buildPetTrayMenuItems({ visible: false, sleeping: true });

    expect(itemLabels(nodes)).toEqual([
      '显示桌宠',
      '起来',
      '回到原位',
      '退出桌宠',
    ]);
  });

  it('显示/隐藏切换仅影响首项，睡觉切换仅影响睡觉项', () => {
    const visibleAwake = buildPetTrayMenuItems({ visible: true, sleeping: false });
    const hiddenAwake = buildPetTrayMenuItems({ visible: false, sleeping: false });
    const visibleSleeping = buildPetTrayMenuItems({ visible: true, sleeping: true });

    expect(itemLabels(visibleAwake)[0]).toBe('隐藏桌宠');
    expect(itemLabels(hiddenAwake)[0]).toBe('显示桌宠');
    expect(itemLabels(visibleAwake).slice(1)).toEqual(itemLabels(hiddenAwake).slice(1));

    expect(itemLabels(visibleAwake)[1]).toBe('睡觉');
    expect(itemLabels(visibleSleeping)[1]).toBe('起来');
    expect(itemLabels(visibleAwake)[0]).toBe(itemLabels(visibleSleeping)[0]);
  });

  it('分隔项位置固定：首项之后与退出项之前各一条', () => {
    const nodes = buildPetTrayMenuItems({ visible: true, sleeping: false });

    expect(nodes).toHaveLength(6);
    expect(nodes[1]).toEqual({ kind: 'separator' });
    expect(nodes[4]).toEqual({ kind: 'separator' });
    expect(nodes[0].kind).toBe('item');
    expect(nodes[2].kind).toBe('item');
    expect(nodes[3].kind).toBe('item');
    expect(nodes[5].kind).toBe('item');
  });
});
