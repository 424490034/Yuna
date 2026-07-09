// info 错误消息常量映射表，key 为错误码，value 为用户可读的错误提示
export const ErrorMessageRecord = {
  // ========== 核心层 AI 运行时错误 ==========
  // info 未配置 Provider
  AIRUNTIME_PROVIDER_NOT_READY: '未配置 AI 模型提供商，请前往设置页配置',
  // info 未选择模型
  AIRUNTIME_MODEL_NOT_READY: '未选择 AI 模型，请前往设置页选择模型',
  // info 协议不支持
  AIRUNTIME_PROTOCOL_UNSUPPORTED: '当前模型协议暂不支持，请更换模型后重试',
  // info Skills 加载失败
  AIRUNTIME_SKILL_LOAD_FAILED: 'AI 技能配置加载失败',
  // info 工具调用失败
  AIRUNTIME_TOOL_CALL_FAILED: 'AI 工具调用失败，请重试',
  // info 配置无效
  AIRUNTIME_CONFIG_INVALID: 'AI 运行时配置无效',
  // info 认证失败
  AIRUNTIME_UNAUTHORIZED: 'AI 服务认证失败，请重启应用',
  // info 请求频率超限
  AIRUNTIME_RATE_LIMITED: 'AI 请求过于频繁，请稍后重试',
  // info SSRF 拦截
  AIRUNTIME_SSRF_BLOCKED: '模型服务地址被安全策略拦截',

  // ========== Edge AI 错误 ==========
  // info Edge AI 调用超时
  EDGE_AI_TIMEOUT: 'AI 调用超时，请检查网络后重试',
  // info URL 被拦截
  EDGE_AI_FORBIDDEN_URL: '当前页面不支持 AI 分析',
  // info Edge AI 内部错误
  EDGE_AI_INTERNAL: 'Edge AI 服务异常，请稍后重试',

  // ========== Wallpaper AI 错误 ==========
  // info 壁纸 AI 调用超时
  WALLPAPER_AI_TIMEOUT: '壁纸 AI 调用超时，请重试',
  // info 壁纸格式不支持
  WALLPAPER_AI_UNSUPPORTED_FORMAT: '当前壁纸格式不支持 AI 分析',
  // info 壁纸 AI 内部错误
  WALLPAPER_AI_INTERNAL: '壁纸 AI 服务异常，请稍后重试',

  // ========== Desktop AI 错误 ==========
  // info 桌面 AI 调用超时
  DESKTOP_AI_TIMEOUT: '桌面 AI 调用超时，请重试',
  // info 文件过大
  DESKTOP_AI_FILE_TOO_LARGE: '文件过大，请选择 50MB 以内的文件',
  // info 文件类型不支持
  DESKTOP_AI_UNSUPPORTED_TYPE: '不支持的文件类型',
  // info 桌面 AI 内部错误
  DESKTOP_AI_INTERNAL: '桌面 AI 服务异常，请稍后重试',
} as const;
