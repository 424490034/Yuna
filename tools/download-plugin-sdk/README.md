# yuna-download-plugin-sdk

Yuna 下载插件 TypeScript API。插件脚本最终必须打包为单个 JS 文件并放到包根，清单 `main` 指向该文件。

```ts
import { definePlugin, type PluginHookRequest } from 'yuna-download-plugin-sdk';

definePlugin({
  hooks: {
    beforeCreate: (request: PluginHookRequest) => request,
  },
});
```

- 只使用宿主 `globalThis.yuna` 暴露的能力。
- 禁止 `require`/`import`/`eval`/`Function`/`Proxy`。
- 模块级状态不跨调用保留，持久化使用 `yuna.storage`。
- 完整说明见 `docs/download-plugins-sdk.md`。
