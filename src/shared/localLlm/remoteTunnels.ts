/**
 * 租用实例隧道的共享类型。
 */

// 隧道信息
export interface RemoteTunnelInfo {
  key: string;
  instanceId: number;
  name: string;
  // 本地映射端口
  localPort: number;
  // 实例上的端口
  remotePort: number;
  status: 'opening' | 'ready' | 'down';
  createdAt: number;
}
