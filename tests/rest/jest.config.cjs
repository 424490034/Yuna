/**
 * aiRuntime REST 端点测试专用 jest 配置
 *
 * 与渲染进程测试隔离：
 * - 不加载 check-build-exists（纯 REST 测试不依赖渲染构建）
 * - 使用 node 环境（非 jsdom 自定义环境）
 * - 串行执行（maxWorkers=1），避免共享被测实例时的副作用互扰
 */
module.exports = {
  rootDir: '../..',
  testEnvironment: 'node',
  testMatch: ['<rootDir>/tests/rest/**/*.spec.ts'],
  moduleFileExtensions: ['js', 'ts', 'json'],
  transform: {
    '^.+\\.ts$': ['ts-jest', { tsconfig: '<rootDir>/tests/rest/tsconfig.json' }],
  },
  maxWorkers: 1,
  testTimeout: 30000,
  verbose: true,
};
