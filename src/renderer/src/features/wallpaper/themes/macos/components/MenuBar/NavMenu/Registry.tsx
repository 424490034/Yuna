import React from 'react';
import { MacNavMenuItemKey } from '../../../consts/navMenu/navMenuKey';
import type { MacMenuItem } from '../../../providers/ContextMenuProvider';
import { DesktopAppOpen } from './DesktopAppOpen';
import { ClipboardPanel } from './Clipboard/ClipboardPanel';

export type NavMenuComponent = React.ComponentType<{
  item: MacMenuItem;
  onDone?: () => void;
}>;

const registry: Record<string, NavMenuComponent> = {
  [MacNavMenuItemKey.NavDesktopApp]: DesktopAppOpen,
  [MacNavMenuItemKey.NavClipboardPanel]: ClipboardPanel,
};

export function getNavMenuComponent(key?: string): NavMenuComponent | null {
  if (!key) return null;
  return registry[key] || null;
}
