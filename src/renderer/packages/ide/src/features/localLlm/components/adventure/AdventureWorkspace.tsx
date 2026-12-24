/**
 * Adventure 工作区：列表与游玩视图之间切换。
 */
import type { ReactElement } from 'react';
import { useAdventureWorkspace } from '../../hooks/useAdventureWorkspace';
import { AdventureList } from './AdventureList';
import { AdventurePlayView } from './AdventurePlayView';

// Adventure 工作区
export function AdventureWorkspace(): ReactElement {
  const state = useAdventureWorkspace();
  return state.adv ? <AdventurePlayView state={state} /> : <AdventureList state={state} />;
}
