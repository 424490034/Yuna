/**
 * styled-components DefaultTheme 类型增强
 * 为 ide 独立页面提供统一的主题类型定义（当前为空扩展，后续按需补充）
 */
import 'styled-components';

declare module 'styled-components' {
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type
  export interface DefaultTheme {}
}
