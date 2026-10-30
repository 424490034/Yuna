// info 输入区文件 UI Part 类型 — 从 Inputbar 类型模块独立，供长期入口复用
// info 对应 YuanMessagePart 的 file 类型

// info 文件 UI Part
export interface FileUIPart {
  // info 文件名称
  name: string;
  // info MIME 类型
  type: string;
  // info base64 data URL（无本地路径时的兜底，如剪贴板粘贴图片）
  data?: string;
  // info 本地文件绝对路径（优先，供视觉/处理工具按路径读取）
  path?: string;
  // info 文件大小（字节）
  size: number;
  // info 唯一标识
  uid: string;
}
