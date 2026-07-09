declare module 'get-windows-shortcut-properties' {
  export type WindowsShortcutProperties = {
    TargetPath?: string;
    IconLocation?: string;
    IconIndex?: number;
    WorkingDirectory?: string;
    Arguments?: string;
  };

  export type WindowsShortcutPropertiesModule = {
    sync: (shortcutPaths: string[]) => WindowsShortcutProperties[];
  };

  const shortcutProperties: WindowsShortcutPropertiesModule;

  export default shortcutProperties;
}
