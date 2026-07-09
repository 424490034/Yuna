/**
 * @file 指令执行文件
 */
import { xlOrderRun, executeOrder } from './basics';
import { parsePackage, parsePackageStr } from './packageFile';

// 只负责执行不管回调的执行函数
function orderNow(order: string, path: string | undefined) {
  executeOrder(order, order, () => {}, path);
}

export { xlOrderRun, executeOrder, parsePackage, parsePackageStr, orderNow };
