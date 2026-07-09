import { ShortcutMap } from './types';

export const SHORTCUTS_STORAGE_KEY = 'canvasBoard.shortcuts';

export const DEFAULT_SHORTCUTS: ShortcutMap = {
  brush: { ctrl: true, alt: true, shift: false, key: '1' },
  arrow: { ctrl: true, alt: true, shift: false, key: '2' },
  ellipse: { ctrl: true, alt: true, shift: false, key: '3' },
  rect: { ctrl: true, alt: true, shift: false, key: '4' },
  text: { ctrl: true, alt: true, shift: false, key: '5' },
};
