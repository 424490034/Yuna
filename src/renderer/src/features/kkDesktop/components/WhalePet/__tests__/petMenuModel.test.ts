/**
 * petMenuModel.test.ts — 菜单契约与纯逻辑测试。
 * 覆盖：第三方「更多」收纳规则（唯一 label 平铺/重名按 owner 分组）、
 * 菜单合并（占位天气/余额启用覆盖 + 扩展区插入 settings 之前 + 更多占位）、
 * IPC 契约常量与事件名。
 */
import { groupThirdMenuItems, mergePetMenuItems, PET_WEATHER_REFRESH_EVENT, PET_BALANCE_REFRESH_EVENT, PET_TODOS_OPEN_EVENT, PET_CHAT_OPEN_EVENT, PET_MENU_ACTION_EVENT, PET_MENU_ITEMS_EVENT, PET_MENU_CLICK_CHANNEL } from '../petMenuModel';
import type { PetMenuItem } from '../PetContextMenu';

/** 与 index.tsx 构建一致的既有 11 项基线（天气/余额为 disabled 占位） */
const baseItems: PetMenuItem[] = [
  { id: 'board', label: '用量看板' },
  { id: 'tasks', label: '任务列表' },
  { id: 'voice', label: '语音输入', disabled: true },
  { id: 'voiceAnnounce', label: '关闭语音播报' },
  { id: 'feed', label: '喂食' },
  { id: 'weather', label: '明日天气（即将上线）', disabled: true },
  { id: 'balance', label: '余额查询（即将上线）', disabled: true },
  { id: 'settings', label: '桌宠设置', separatedBefore: true },
  { id: 'skin', label: '切换为精灵球' },
  { id: 'hide', label: '隐藏桌宠' },
  { id: 'quit', label: '退出桌宠' },
];

describe('groupThirdMenuItems 更多收纳规则', () => {
  it('label 全部唯一时平铺（flat，保留原顺序与 owner）', () => {
    const view = groupThirdMenuItems([
      { owner: '插件A', label: '翻译' },
      { owner: '插件B', label: '总结' },
    ]);
    expect(view.mode).toBe('flat');
    if (view.mode === 'flat') {
      expect(view.entries).toEqual([
        { owner: '插件A', label: '翻译' },
        { owner: '插件B', label: '总结' },
      ]);
    }
  });

  it('出现重名 label 时按 owner 分子菜单（分组按首次出现排序）', () => {
    const view = groupThirdMenuItems([
      { owner: '插件B', label: '翻译' },
      { owner: '插件A', label: '总结' },
      { owner: '插件B', label: '总结' },
    ]);
    expect(view.mode).toBe('byOwner');
    if (view.mode === 'byOwner') {
      expect(view.groups.map((group) => group.owner)).toEqual(['插件B', '插件A']);
      expect(view.groups[0].items).toEqual([
        { owner: '插件B', label: '翻译' },
        { owner: '插件B', label: '总结' },
      ]);
      expect(view.groups[1].items).toEqual([{ owner: '插件A', label: '总结' }]);
    }
  });

  it('空列表返回 flat 空条目', () => {
    const view = groupThirdMenuItems([]);
    expect(view).toEqual({ mode: 'flat', entries: [] });
  });

  it('单项返回 flat 平铺', () => {
    const view = groupThirdMenuItems([{ owner: '插件A', label: '翻译' }]);
    expect(view.mode).toBe('flat');
    if (view.mode === 'flat') {
      expect(view.entries).toHaveLength(1);
    }
  });
});

describe('mergePetMenuItems 菜单合并', () => {
  it('占位天气/余额被替换为启用态标准项', () => {
    const merged = mergePetMenuItems(baseItems, false, false);
    /** 天气替换结果 */
    const weather = merged.find((item) => item.id === 'weather');
    expect(weather).toEqual({ id: 'weather', label: '查询天气' });
    expect(weather?.disabled).toBeUndefined();
    /** 余额替换结果 */
    const balance = merged.find((item) => item.id === 'balance');
    expect(balance?.label).toBe('查看余额');
    expect(balance?.disabled).toBeUndefined();
  });

  it('扩展区块插入在 settings 之前且首个区块项带分隔线，更多缺席', () => {
    const merged = mergePetMenuItems(baseItems, false, false);
    expect(merged.map((item) => item.id)).toEqual([
      'board',
      'tasks',
      'voice',
      'voiceAnnounce',
      'feed',
      'weather',
      'balance',
      'chat',
      'whisper',
      'todos',
      'sleep',
      'home',
      'manage',
      'settings',
      'skin',
      'hide',
      'quit',
    ]);
    /** 待办为扩展区块首项，带分隔线 */
    expect(merged.find((item) => item.id === 'todos')?.separatedBefore).toBe(true);
    expect(merged.find((item) => item.id === 'more')).toBeUndefined();
  });

  it('碎碎念入口紧跟对话项之后且唯一（入口可达）', () => {
    const merged = mergePetMenuItems(baseItems, false, false);
    /** 碎碎念项下标 */
    const whisperIndex = merged.findIndex((item) => item.id === 'whisper');
    expect(merged[whisperIndex]).toEqual({ id: 'whisper', label: '碎碎念' });
    expect(whisperIndex).toBe(merged.findIndex((item) => item.id === 'chat') + 1);
    expect(merged.filter((item) => item.id === 'whisper')).toHaveLength(1);
  });

  it('入参已含碎碎念项时不重复插入', () => {
    const merged = mergePetMenuItems(
      [
        { id: 'chat', label: '对话' },
        { id: 'whisper', label: '碎碎念' },
        { id: 'settings', label: '桌宠设置' },
      ],
      false,
      false,
    );
    expect(merged.filter((item) => item.id === 'whisper')).toHaveLength(1);
  });

  it('对话菜单项紧跟余额之后且唯一（入口可达）', () => {
    const merged = mergePetMenuItems(baseItems, false, false);
    /** 对话项下标 */
    const chatIndex = merged.findIndex((item) => item.id === 'chat');
    expect(merged[chatIndex]).toEqual({ id: 'chat', label: '对话' });
    expect(chatIndex).toBe(merged.findIndex((item) => item.id === 'balance') + 1);
    expect(merged.filter((item) => item.id === 'chat')).toHaveLength(1);
  });

  it('入参已含对话项时不重复插入且保留原位', () => {
    const merged = mergePetMenuItems(
      [
        { id: 'weather', label: '查询天气' },
        { id: 'balance', label: '查看余额' },
        { id: 'chat', label: '对话' },
        { id: 'settings', label: '桌宠设置' },
      ],
      false,
      false,
    );
    expect(merged.filter((item) => item.id === 'chat')).toHaveLength(1);
    expect(merged.findIndex((item) => item.id === 'chat')).toBe(2);
  });

  it('sleeping 时睡觉项文案切换为「起来」', () => {
    const merged = mergePetMenuItems(baseItems, true, false);
    expect(merged.find((item) => item.id === 'sleep')?.label).toBe('起来');
  });

  it('有第三方项时更多项插入在 manage 之后 settings 之前', () => {
    const merged = mergePetMenuItems(baseItems, false, true);
    /** 项 id 序列 */
    const ids = merged.map((item) => item.id);
    expect(ids.indexOf('more')).toBeGreaterThan(ids.indexOf('manage'));
    expect(ids.indexOf('more')).toBeLessThan(ids.indexOf('settings'));
    expect(merged.find((item) => item.id === 'more')?.separatedBefore).toBe(true);
  });

  it('传入列表缺 settings 时扩展区块追加尾部', () => {
    const merged = mergePetMenuItems([{ id: 'board', label: '用量看板' }], false, false);
    expect(merged.map((item) => item.id)).toEqual([
      'board',
      'weather',
      'balance',
      'chat',
      'whisper',
      'todos',
      'sleep',
      'home',
      'manage',
    ]);
  });

  it('传入列表已有启用态天气项时不覆盖不重复追加', () => {
    const merged = mergePetMenuItems(
      [
        { id: 'weather', label: '查询天气' },
        { id: 'settings', label: '桌宠设置' },
      ],
      false,
      false,
    );
    expect(merged.filter((item) => item.id === 'weather')).toHaveLength(1);
    expect(merged.find((item) => item.id === 'weather')?.label).toBe('查询天气');
  });

  it('扩展区块幂等：入参已含扩展项 id 时不再插入扩展区块（重复项只出现一次）', () => {
    const merged = mergePetMenuItems(
      [
        { id: 'board', label: '用量看板' },
        { id: 'todos', label: '待办事项', separatedBefore: true },
        { id: 'sleep', label: '睡觉' },
        { id: 'home', label: '回到原位' },
        { id: 'manage', label: '宠物管理' },
        { id: 'settings', label: '桌宠设置' },
      ],
      false,
      false,
    );
    /** 每个扩展动作 id 全列表仅出现一次 */
    for (const id of ['todos', 'sleep', 'home', 'manage'] as const) {
      expect(merged.filter((item) => item.id === id)).toHaveLength(1);
    }
    /** 已有扩展项原位保留（插入点不再追加第二个扩展区块；缺天气/余额/对话仍补插） */
    expect(merged.map((item) => item.id)).toEqual([
      'board',
      'todos',
      'sleep',
      'home',
      'manage',
      'weather',
      'balance',
      'chat',
      'whisper',
      'settings',
    ]);
  });

  it('更多入口幂等：入参已含 more 项时不重复插入', () => {
    const merged = mergePetMenuItems(
      [{ id: 'board', label: '用量看板' }],
      false,
      true,
    );
    /** 手工合并一次模拟调用方已含 more 的列表，再次合并不重复 */
    const withMore = [...merged];
    const again = mergePetMenuItems(withMore, false, true);
    expect(again.filter((item) => item.id === 'more')).toHaveLength(1);
  });

  it('既有非占位项保持原样（零回退）', () => {
    const merged = mergePetMenuItems(baseItems, false, false);
    expect(merged.find((item) => item.id === 'voice')).toEqual({
      id: 'voice',
      label: '语音输入',
      disabled: true,
    });
    expect(merged.find((item) => item.id === 'quit')?.label).toBe('退出桌宠');
  });
});

describe('菜单契约常量', () => {
  it('事件与通道名符合 IPC 契约', () => {
    expect(PET_WEATHER_REFRESH_EVENT).toBe('pet-weather:refresh');
    expect(PET_BALANCE_REFRESH_EVENT).toBe('pet-balance:refresh');
    expect(PET_TODOS_OPEN_EVENT).toBe('pet-todos:open');
    expect(PET_CHAT_OPEN_EVENT).toBe('pet-chat:open');
    expect(PET_MENU_ACTION_EVENT).toBe('pet-menu:action');
    expect(PET_MENU_ITEMS_EVENT).toBe('pet:menu-items');
    expect(PET_MENU_CLICK_CHANNEL).toBe('pet:menu-click');
  });
});
