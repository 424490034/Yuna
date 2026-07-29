/**
 * styled-components DefaultTheme 类型增强
 *
 * 将 NotepadThemeColors 合并到 DefaultTheme 中，
 * 使所有 styled 组件可通过 props.theme.xxx 访问记事本主题色值。
 */
import 'styled-components';
import { NotepadThemeColors } from '../features/notepad/consts/editorThemes';

declare module 'styled-components' {
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type
  export interface DefaultTheme extends NotepadThemeColors {}
}