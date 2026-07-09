// info 通用 fallback span presenter — 仅有 inputs/outputs/raw
// info 对齐 cherry-studio spanPresenters.tsx 中的 genericPresenter
import type { SpanPresenter } from './types';
import { defaultTabs } from './spanHelpers';

/** 通用 fallback — 仅有 inputs/outputs/raw */
export const genericPresenter: SpanPresenter = {
  match: () => true,
  build: (node, t) => ({ rows: [], tabs: defaultTabs(node, t) }),
};
