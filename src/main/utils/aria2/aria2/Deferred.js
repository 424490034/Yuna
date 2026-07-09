/**
 * Promise延迟对象实现
 *
 * 用途：创建一个可在外部resolve/reject的Promise对象
 * 设计模式：暴露Promise的控制权，允许异步操作在外部控制Promise状态
 *
 * 使用场景：
 * - 需要在Promise创建后，由外部事件触发resolve/reject
 * - 适用于异步操作的回调式控制
 * - JSON-RPC调用中用于存储和后续处理响应
 *
 * 使用方式：
 * const deferred = new Deferred()
 * deferred.promise.then(result => console.log(result))
 * deferred.resolve('成功结果') // 触发Promise解决
 * // 或
 * deferred.reject(new Error('失败原因')) // 触发Promise拒绝
 *
 * 结构：
 * - promise: Promise实例
 * - resolve: 解决Promise的函数
 * - reject: 拒绝Promise的函数
 */

/**
 * 创建延迟Promise对象
 * @constructor
 * @returns {Object} 包含promise、resolve、reject的对象
 */
function Deferred() {
  /**
   * Promise实例，用于异步操作
   * @type {Promise}
   */
  this.promise = new Promise((resolve, reject) => {
    /**
     * 解决Promise的函数
     * @type {Function}
     */
    this.resolve = resolve

    /**
     * 拒绝Promise的函数
     * @type {Function}
     */
    this.reject = reject
  })
}

export default Deferred
