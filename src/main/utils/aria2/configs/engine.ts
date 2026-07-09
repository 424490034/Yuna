/**
 * 不同平台的Aria2引擎二进制文件名映射
 * 根据操作系统平台确定对应的可执行文件名
 */
export const engineBinMap = {
  darwin: 'aria2c', // macOS平台
  win32: 'aria2c.exe', // Windows平台
  linux: 'aria2c', // Linux平台
};

/**
 * 不同平台和架构的Aria2引擎架构映射
 * 用于确定在特定平台和CPU架构下使用的引擎版本
 */
export const engineArchMap = {
  darwin: {
    x64: 'x64', // macOS x64架构
    arm64: 'arm64', // macOS ARM64架构(Apple Silicon)
  },
  win32: {
    ia32: 'ia32', // Windows 32位架构
    x64: 'x64', // Windows 64位架构
    arm64: 'x64', // Windows ARM64架构(使用x64版本)
  },
  linux: {
    x64: 'x64', // Linux x64架构
    arm: 'armv7l', // Linux ARM架构
    arm64: 'arm64', // Linux ARM64架构
  },
};
