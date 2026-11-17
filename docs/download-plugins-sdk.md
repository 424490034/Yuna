# 下载插件 SDK 与开发工具链

下载插件只维护 Yuna 自有生态。插件包根目录必须包含 `plugin.json`，脚本入口必须是单个 `.js` 文件，清单只识别 `engines.yuna`。

## 1. SDK

TypeScript API 位于 `tools/download-plugin-sdk`：

```ts
import {
  defineManifest,
  definePlugin,
  type PluginHookRequest,
} from '../../../tools/download-plugin-sdk/src';

definePlugin({
  hooks: {
    beforeCreate: (request: PluginHookRequest) => ({
      ...request,
      outs: request.outs ?? 'plugin-output.bin',
    }),
  },
  commands: {
    echo: (payload) => ({ ok: true, payload }),
  },
});
```

- `definePlugin` 只调用宿主 `globalThis.yuna.registerHook` 与 `commands.register`，不引入 Node 全局、定时器或模块加载。
- 模块级状态不会跨调用保留；持久化必须使用 `yuna.storage`。
- 插件脚本必须是单文件 IIFE，禁止 `require`、`import`、`eval`、`Function` 与动态代码。
- 可用能力以清单 `permissions` 声明，宿主按能力逐项放行；未声明的能力调用会被拒绝。

## 2. 脚手架

```bash
pnpm run plugin:init -- ./my-plugin --id my.plugin --template minimal
```

模板：

| 模板 | 内容 |
| --- | --- |
| `minimal` | `beforeCreate` 钩子与单文件 `main.js` |
| `declarative` | 仅声明式文件名规则，无脚本 |
| `command` | `beforeCreate` 钩子与一个非公开命令 |

生成物包含 `plugin.json`、`main.js`、`package.json`、`README.md` 与 `.gitignore`，可直接 `validate` 与 `package`。

## 3. 校验、打包与签名

```bash
# 只读校验清单、入口、规则、命令 schema 与文件限制
pnpm run plugin:validate -- --dir ./my-plugin

# 生成可复现 .yunaext；--zip 输出 .zip
pnpm run plugin:package -- --dir ./my-plugin --out ./dist/my-plugin.yunaext

# 生成开发密钥
pnpm run plugin:keygen -- --out ./secure-output --key-id local-dev

# 签名并自检
pnpm run plugin:sign -- --dir ./my-plugin \
  --key ./secure-output/private-key.pem --key-id local-dev

# 用可信公钥校验签名
pnpm run plugin:validate -- --dir ./my-plugin \
  --trusted-keys ./secure-output/trusted-keys.json

# 离线校验并导入已签名的市场索引
pnpm run plugin:market:verify -- ./index.json \
  --signature ./index.json.sig --trusted-keys ./secure-output/trusted-keys.json
pnpm run plugin:market:import -- ./index.json \
  --signature ./index.json.sig --trusted-keys ./secure-output/trusted-keys.json \
  --url https://plugins.example.com/index.json --data-dir ./plugin-data
```

打包与签名共用同一份规范化文件清单：

- 排除 `.git`、`node_modules`、`.staging`、`*.test.*`、`*.spec.*`、`private-key.pem`、`trusted-keys.json` 与系统临时文件。
- 根级 `plugin.sig` 参与打包但不参与摘要计算。
- 归档条目排序、固定时间戳与固定压缩参数，同一输入连续打包的 SHA-256 一致。
- 限制：归档 32 MiB、条目 256、解压总量 12 MiB、单文件 4 MiB、层级 8、`plugin.json` 256 KiB。

## 4. 清单与命令

最小清单：

```json
{
  "apiVersion": 2,
  "id": "example.plugin",
  "name": "Example",
  "version": "1.0.0",
  "hooks": ["beforeCreate"],
  "permissions": ["log"],
  "engines": { "yuna": ">=0.0.3" },
  "main": "main.js"
}
```

Headless 命令支持 `public`、`params` 与 `result`：

```json
{
  "id": "echo",
  "title": "Echo",
  "public": false,
  "params": {
    "type": "object",
    "properties": { "text": { "type": "string" } },
    "required": ["text"],
    "additionalProperties": false
  },
  "result": { "type": "object" }
}
```

`params`/`result` 使用受控 JSON Schema 子集；未知关键字、`__proto__`/`constructor`/`prototype`、超深嵌套会被拒绝。

## 5. 安装与验证

Headless 默认只接受受信任密钥签名的包；开发环境可通过 `allowUnsigned` 或 `YUNA_HEADLESS_PLUGIN_ALLOW_UNSIGNED=1` 放行未签名包。桌面与 Headless 共用同一份清单、包格式、摘要与签名载荷。

验收建议：

1. `plugin:validate` 通过。
2. `plugin:package` 连续两次 SHA-256 一致。
3. 安装后桌面与 Headless 均可触发 `beforeCreate`，命令调用按 schema 校验。
4. 篡改任一文件后签名校验变为 `invalid`。
