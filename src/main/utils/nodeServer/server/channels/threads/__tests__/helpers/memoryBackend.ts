// info 内存版绑定存储后端，供渠道线程存储/服务单测复用

import type { ChannelThreadBindingBackend } from '../../ChannelThreadBindingStore';

/** 内存后端：保存单个值，可注入损坏数据 */
export class MemoryThreadBindingBackend implements ChannelThreadBindingBackend {
  /** 当前保存的原始值 */
  public value: unknown = undefined;

  /** 读取原始值 */
  read(): unknown {
    return this.value;
  }

  /** 写入原始值 */
  write(value: unknown): void {
    this.value = value;
  }
}
