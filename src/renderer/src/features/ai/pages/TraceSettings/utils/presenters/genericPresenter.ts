import type { SpanPresenter } from './types';
import { defaultTabs } from './spanHelpers';

/** 通用 fallback — 仅有 inputs/outputs/raw */
export const genericPresenter: SpanPresenter = {
  match: () => true,
  build: (node, t) => ({ rows: [], tabs: defaultTabs(node, t) }),
};
