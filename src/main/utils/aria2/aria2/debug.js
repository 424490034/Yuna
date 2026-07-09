/**
 * Aria2调试日志模块
 *
 * 用途：为Aria2客户端提供调试级别的日志输出功能
 * 功能：监听Aria2客户端的关键事件并输出调试信息
 *
 * 事件监听：
 * - open: 连接建立时触发
 * - close: 连接关闭时触发
 * - input: 接收消息时触发（当前已注释掉详细输出）
 * - output: 发送消息时触发（当前已注释掉详细输出）
 *
 * 使用方式：
 * import debug from './debug'
 * debug(aria2Client) // 启用调试输出
 *
 * 注意：input/output事件默认注释掉了详细日志，需要时可取消注释
 * 使用util.inspect进行对象深度检查，支持颜色输出
 */


/**
 * 为Aria2客户端添加调试事件监听
 * @param {Object} aria2 - Aria2客户端实例
 */
export default function debug(aria2) {
  aria2.on('open', () => {
    console.log('aria2', 'OPEN')
  })

  aria2.on('close', () => {
    console.log('aria2', 'CLOSE')
  })

  aria2.on('input', () => {
    // 取消注释以启用接收消息的详细调试输出
    // console.log('aria2', 'IN')
    // console.log(inspect(m, { depth: null, colors: true }))
  })

  aria2.on('output', () => {
    // 取消注释以启用发送消息的详细调试输出
    // console.log('aria2', 'OUT')
    // console.log(inspect(m, { depth: null, colors: true }))
  })
}
