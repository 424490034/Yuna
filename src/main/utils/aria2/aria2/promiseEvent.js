/**
 * Promise事件工具模块
 *
 * 用途：将EventEmitter的事件转换为Promise，用于异步等待特定事件
 * 设计模式：事件驱动编程中的Promise封装模式
 *
 * 使用场景：
 * - 等待单次事件触发（如WebSocket连接成功）
 * - 将基于事件的API转换为Promise-based API
 * - 异步等待Aria2客户端的连接/关闭事件
 *
 * 特性：
 * - 自动清理事件监听器，防止内存泄漏
 * - 同时监听错误事件，提供统一的错误处理
 * - 一次性使用，事件触发后立即清理监听器
 *
 * 使用方式：
 * import promiseEvent from './promiseEvent'
 * const data = await promiseEvent(emitter, 'data') // 等待'data'事件
 *
 * 错误处理：
 * 如果触发'error'事件，Promise会被拒绝并传递错误对象
 */

/**
 * 将事件转换为Promise
 * @param {EventEmitter} target - 事件发射器实例
 * @param {string} event - 要监听的事件名称
 * @returns {Promise} 当指定事件触发时解决的Promise
 */
export default function promiseEvent(target, event) {
  return new Promise((resolve, reject) => {
    /**
     * 清理所有事件监听器
     * 防止内存泄漏，确保Promise解决后清理资源
     */
    function cleanup() {
      target.removeListener(event, onEvent)
      target.removeListener('error', onError)
    }

    /**
     * 事件触发时的处理函数
     * @param {*} data - 事件传递的数据
     */
    function onEvent(data) {
      resolve(data)
      cleanup()
    }

    /**
     * 错误事件的处理函数
     * @param {Error} err - 错误对象
     */
    function onError(err) {
      reject(err)
      cleanup()
    }

    target.addListener(event, onEvent)
    target.addListener('error', onError)
  })
}
