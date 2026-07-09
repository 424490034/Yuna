import { globalShortcut } from 'electron';

export function registerTest(shortcut: string) {
  const status = globalShortcut.register(shortcut, () => {
    return 'test';
  });

  globalShortcut.unregister(shortcut);

  return status;
}
