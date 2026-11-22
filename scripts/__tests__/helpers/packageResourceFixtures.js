const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// 仓库根目录与真实打包配置
const ROOT = path.resolve(__dirname, '..', '..', '..');
const BUILD_CONFIG = require(path.join(ROOT, 'package.json')).build;

// 提取错误码，便于断言失败类型
function codes(result) {
  return result.errors.map((error) => error.code);
}

// 按错误码与资源 id 查找错误
function findError(result, code, id) {
  return result.errors.find((error) => error.code === code && (!id || error.id === id));
}

// 创建临时资源根目录，测试结束自动清理
function createTempRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-package-resources-'));
  return {
    root,
    cleanup: () => fs.rmSync(root, { recursive: true, force: true }),
  };
}

// 在临时根目录写入文件（自动创建父目录）
function writeTempFile(root, relative, content = '') {
  const target = path.join(root, relative);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content, 'utf8');
}

module.exports = { ROOT, BUILD_CONFIG, codes, findError, createTempRoot, writeTempFile };
