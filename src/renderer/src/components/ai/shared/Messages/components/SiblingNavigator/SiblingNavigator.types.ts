// info SiblingNavigator 类型定义 - 分支导航器组件 Props
import type { YuanUIMessage } from '../../../types/message';

// info SiblingNavigator 组件 Props
export interface SiblingNavigatorProps {
  // info 当前消息
  message: YuanUIMessage;
  // info 新建分支回调（传递 messageId）
  onNewBranch?: (messageId: string) => void;
}
