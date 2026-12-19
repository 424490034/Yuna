/** 官方 input-trigger 菜单状态归约器。 */
import type { InputTriggerCandidate, InputTriggerSource } from './dshInputTriggerTypes';
import type { TriggerHit } from './dshInputTriggerTypes';

/** 菜单分组状态。 */
export interface TriggerMenuGroup {
  readonly source: string; readonly showGroupTitle?: boolean;
  readonly status: 'pending' | 'ready'; readonly items: readonly InputTriggerCandidate[];
}
/** 菜单纯状态。 */
export interface TriggerMenuState {
  readonly open: boolean; readonly hit: TriggerHit | null; readonly generation: number;
  readonly groups: readonly TriggerMenuGroup[];
  readonly highlight: { readonly source: string; readonly index: number } | null;
}
/** 菜单归约事件。 */
export type TriggerMenuEvent =
  | { readonly type: 'hit'; readonly hit: TriggerHit | null }
  | { readonly type: 'source-settled'; readonly generation: number; readonly source: string; readonly items?: readonly InputTriggerCandidate[] }
  | { readonly type: 'source-failed'; readonly generation: number; readonly source: string }
  | { readonly type: 'move'; readonly dir: 1 | -1 }
  | { readonly type: 'hover'; readonly source: string; readonly index: number }
  | { readonly type: 'close' };

/** 菜单关闭静息态。 */
export const TRIGGER_MENU_CLOSED: TriggerMenuState = { open: false, hit: null, generation: 0, groups: [], highlight: null };

/** 用当前 trigger 的 source 列表建立 pending 分组。 */
export function seedTriggerGroups(state: TriggerMenuState, sources: readonly Pick<InputTriggerSource, 'name' | 'showGroupTitle'>[]): TriggerMenuState {
  return { ...state, groups: sources.map(source => ({
    source: source.name, ...(source.showGroupTitle === false ? { showGroupTitle: false } : {}), status: 'pending', items: [],
  })), highlight: null };
}

/** 关闭菜单但保留 generation，使在途结果仍可被丢弃。 */
function closed(state: TriggerMenuState): TriggerMenuState {
  return state.open || state.hit !== null || state.groups.length > 0 || state.highlight !== null
    ? { open: false, hit: null, generation: state.generation, groups: [], highlight: null } : state;
}

/** 首个可用高亮；遇到 pending 分组时暂缓，避免快 source 抢焦点。 */
function firstHighlight(groups: TriggerMenuState['groups']): TriggerMenuState['highlight'] {
  for (const group of groups) {
    if (group.status === 'pending') return null;
    if (group.items.length > 0) return { source: group.source, index: 0 };
  }
  return null;
}

/** 仅保留仍指向 ready 候选的高亮。 */
function validHighlight(highlight: TriggerMenuState['highlight'], groups: TriggerMenuState['groups']): TriggerMenuState['highlight'] {
  if (highlight === null) return null;
  const group = groups.find(item => item.source === highlight.source);
  return group?.status === 'ready' && highlight.index < group.items.length ? highlight : null;
}

/** 分组结算或移除后重算共享高亮。 */
function settledHighlight(highlight: TriggerMenuState['highlight'], groups: TriggerMenuState['groups']): TriggerMenuState['highlight'] {
  const valid = validHighlight(highlight, groups);
  if (valid !== null) return valid;
  if (highlight !== null && groups.some(group => group.source === highlight.source && group.status === 'pending')) return highlight;
  return firstHighlight(groups);
}

/** 将 ready 分组展开为键盘遍历顺序。 */
function positions(groups: TriggerMenuState['groups']): { source: string; index: number }[] {
  const result: { source: string; index: number }[] = [];
  for (const group of groups) {
    if (group.status !== 'ready') continue;
    group.items.forEach((_item, index) => result.push({ source: group.source, index }));
  }
  return result;
}

/** 所有分组都已结算且无候选项时菜单应自动关闭。 */
function allReadyEmpty(groups: TriggerMenuState['groups']): boolean {
  return groups.every(group => group.status === 'ready' && group.items.length === 0);
}

/** 归约一个菜单事件。 */
export function reduceTriggerMenu(state: TriggerMenuState, event: TriggerMenuEvent): TriggerMenuState {
  switch (event.type) {
    case 'hit':
      if (event.hit === null) return closed(state);
      return { open: true, hit: event.hit, generation: state.generation + 1,
        groups: state.groups.map(group => ({ ...group, status: 'pending' })), highlight: state.highlight };
    case 'source-settled': {
      if (!state.open || event.generation !== state.generation) return state;
      const index = state.groups.findIndex(group => group.source === event.source);
      if (index < 0) return state;
      const groups = state.groups.map((group, current) => current === index
        ? { ...group, status: 'ready' as const, items: event.items ?? [] } : group);
      if (allReadyEmpty(groups)) return closed(state);
      return { ...state, groups, highlight: settledHighlight(state.highlight, groups) };
    }
    case 'source-failed': {
      if (!state.open || event.generation !== state.generation) return state;
      if (!state.groups.some(group => group.source === event.source)) return state;
      const groups = state.groups.filter(group => group.source !== event.source);
      if (groups.length === 0 || allReadyEmpty(groups)) return closed(state);
      return { ...state, groups, highlight: settledHighlight(state.highlight, groups) };
    }
    case 'move': {
      if (!state.open) return state;
      const list = positions(state.groups);
      if (list.length === 0) return state;
      const at = state.highlight === null ? -1 : list.findIndex(item => item.source === state.highlight?.source && item.index === state.highlight.index);
      const next = list[at < 0 ? (event.dir === 1 ? 0 : list.length - 1) : (at + event.dir + list.length) % list.length];
      if (next === undefined || (state.highlight?.source === next.source && state.highlight.index === next.index)) return state;
      return { ...state, highlight: next };
    }
    case 'hover': {
      if (!state.open) return state;
      const target = validHighlight({ source: event.source, index: event.index }, state.groups);
      if (target === null || (state.highlight?.source === target.source && state.highlight.index === target.index)) return state;
      return { ...state, highlight: target };
    }
    case 'close': return closed(state);
  }
}

/** 仅在 ready 分组里按姓名精确查找候选。 */
export function exactTriggerMatch(groups: TriggerMenuState['groups'], source: string, name: string): InputTriggerCandidate | null {
  const group = groups.find(item => item.source === source);
  return group?.status === 'ready' ? group.items.find(item => item.name === name) ?? null : null;
}
