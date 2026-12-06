/**
 * cordisEsmTransformer — 把 cordis 系列纯 ESM 包转译为 jest 可执行的 CJS。
 *
 * 使用场景：pnpm 依赖树中的 @deepseek-ai/cordis、cordis-plugin-loader、
 * cordis-plugin-include、schemastery、cosmokit 均为 "type": "module" 纯 ESM，
 * 且 cordis-plugin-loader 内部使用 import.meta.url。ts-jest 的 CommonJS 输出
 * 无法承载 import.meta，因此这些包交给本 transformer 用 esbuild 转换。
 *
 * 关键处理：
 *   1. format=cjs，保留动态 import（Loader 用 await import(specifier) 导入插件）
 *   2. import.meta.url 以 JSON 字符串字面量注入（esbuild define），
 *      仅用于 createRequire 定位模块，取值不影响语义
 */
const path = require('node:path');
const { pathToFileURL } = require('node:url');

/** esbuild 实例（惰性加载，避免每次转译重复 require） */
let esbuildModule = null;

/**
 * 读取 esbuild 模块（惰性缓存）
 *
 * @returns esbuild 模块
 */
function getEsbuild() {
  if (!esbuildModule) {
    esbuildModule = require('esbuild');
  }
  return esbuildModule;
}

/**
 * jest transformer 入口：把 ESM 源码转成 CJS
 *
 * @param src 源文件内容
 * @param filename 源文件绝对路径
 * @returns 转译后的代码
 */
module.exports = {
  process(src, filename) {
    // info 以文件真实 URL 作为 import.meta.url，保证 createRequire 收到可用路径
    const fileUrl = pathToFileURL(path.resolve(filename)).href;
    const result = getEsbuild().transformSync(src, {
      format: 'cjs',
      platform: 'node',
      target: 'node20',
      loader: 'js',
      sourcefile: filename,
      define: { 'import.meta.url': JSON.stringify(fileUrl) },
      // info 保留原生动态 import，Loader 依赖它按 specifier 加载插件模块
      supported: { 'dynamic-import': true },
    });
    return { code: result.code };
  },
};
