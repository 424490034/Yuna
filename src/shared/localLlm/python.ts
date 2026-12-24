/**
 * run_python 工具：沙箱 Python 的设置与常量。默认关闭，在设置里打开后才提供给对话。
 */

// Python 工具设置
export interface PythonToolSettings {
  // 是否向对话提供 run_python 工具
  enabled: boolean;
  // 单次运行最长秒数（模型可以要求更短）
  timeoutSeconds: number;
}

export const PYTHON_TIMEOUT_MIN = 5;
export const PYTHON_TIMEOUT_MAX = 300;

// 默认设置
export const DEFAULT_PYTHON_SETTINGS: PythonToolSettings = {
  enabled: false,
  timeoutSeconds: 30,
};

// 代码最长字符数
export const MAX_CODE_CHARS = 100_000;
// 工具文本上限
export const MAX_TOOL_TEXT = 20_000;
