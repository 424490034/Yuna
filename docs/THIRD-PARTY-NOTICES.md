# 第三方代码署名（Third-Party Notices）

本文件登记仓库内收录的第三方开源代码及其许可信息。

## 550C 开机动画

位置：`src/renderer/packages/ide/src/features/yuna/bootAnims/`

- 动画来源：开源项目 [dsh-550c-boot](https://github.com/yannicksong0106/dsh-550c-boot)
- 插件工程作者：Ziyang Song（[@yannicksong0106](https://github.com/yannicksong0106)），MIT License
- 动画原稿（550C 片头页面）：Voidpoket（[@Voidpoket](https://github.com/Voidpoket)）

收录说明：

- CSS 样式表、SVG logo 标记、HUD 界面标记、演出编排脚本、内容增强层均逐字保真收录
- 宿主胶水层（dsh index-inject、webserver 更新路由、DSH 设置槽位、titleBarOverlay 适配）
  未收录，替换为本仓库的 shadow root 运行器（`bootAnimRunner.ts`）
- TypeScript 化、注册表与设置面板适配为本仓库新增
- 原项目许可证为 MIT，全文见上游仓库 LICENSE 文件
