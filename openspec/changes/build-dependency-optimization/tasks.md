# 构建依赖优化 — 任务清单

- [ ] Task 1: 扫描 src/main/ 的 import 依赖，建立主进程依赖白名单
- [ ] Task 2: 识别双面包并保留
- [ ] Task 3: 将渲染进程独用包从 dependencies 移到 devDependencies
- [ ] Task 4: 运行 pnpm install 验证依赖安装
- [ ] Task 5: pnpm run typecheck 类型检查
- [ ] Task 6: 创建 scripts/check-dependency-placement.mjs 脚本，并集成到 pnpm run rules:check 中
- [ ] Task 7: pnpm run lint ESLint 检查
- [ ] Task 8: 开发服务器启动验证（pnpm run dev）
- [ ] Task 9: pnpm run rules:check 确认新增校验生效
- [ ] Task 10: 打包测试体积对比
