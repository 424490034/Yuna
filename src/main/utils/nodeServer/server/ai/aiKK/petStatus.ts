import { LogicFuncProps } from '../../../router';
import { ChatService } from './services/chatService';
import type { PetStatus } from './services/chatService';

/** 获取精灵球状态请求类型 */
type PetStatusProps = LogicFuncProps<PetStatus, void>;

/** 获取精灵球状态 */
export default async function (_requestData: PetStatusProps) {
  /** 获取 ChatService 单例 */
  const service = ChatService.getInstance();
  /** 调用 getPetStatus 获取精灵球状态 */
  return service.getPetStatus();
}
