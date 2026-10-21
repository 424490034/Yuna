// info IDE worker 会话与工具实例的共享类型（帧处理与运行时分处两文件，类型在此集中）
// info 会话条目：ToolSession + 常驻工具实例缓存 + 能力工具实例缓存 + 活跃模型（分档挂点）

import type { IdeToolVendorTool, IdeToolVendorToolSession } from '@oh-my-pi/pi-coding-agent';

import type { IdeCapabilityToolName, IdeToolName } from '../protocol';
import type {
  CapabilityToolHandler,
  CapabilityToolSession,
} from './capabilityToolTypes';

/** worker 会话条目 */
export interface WorkerSession {
  /** 常驻文件套件会话 */
  session: IdeToolVendorToolSession;
  /** 能力工具会话（独立设置实例：外置浏览器有头、桌面坐标安全上限） */
  capabilitySession: CapabilityToolSession;
  /** 常驻工具实例缓存 */
  tools: Map<IdeToolName, IdeToolVendorTool>;
  /** 能力工具实例缓存（桌面会话控制器随会话复用） */
  capabilityTools: Map<IdeCapabilityToolName, CapabilityToolHandler>;
  /** 活跃模型名（分档挂点） */
  activeModel?: string;
}

/** describe 会话桶：按活跃模型隔离（session 闭包捕获本桶模型，杜绝并发 describe 帧的全局竞态） */
export interface DescribeBucket {
  session: IdeToolVendorToolSession;
  tools: Map<IdeToolName, IdeToolVendorTool>;
}
