import { globalShortcut } from 'electron';

export function removeShortcut(shortcut: string) {
  globalShortcut.unregister(shortcut);
}
