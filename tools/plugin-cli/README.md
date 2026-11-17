# yuna-plugin-cli

Yuna 下载插件开发工具链。

```bash
yuna-plugin init ./my-plugin --id my.plugin --template minimal
yuna-plugin validate ./my-plugin
yuna-plugin keygen --out ./secure-output --key-id local-dev
yuna-plugin sign ./my-plugin --key ./secure-output/private-key.pem --key-id local-dev
yuna-plugin validate ./my-plugin --trusted-keys ./secure-output/trusted-keys.json
yuna-plugin package ./my-plugin --out ./dist/my-plugin.yunaext
yuna-plugin market verify ./index.json --signature ./index.json.sig --trusted-keys ./secure-output/trusted-keys.json
yuna-plugin market import ./index.json --signature ./index.json.sig --trusted-keys ./secure-output/trusted-keys.json --url https://plugins.example.com/index.json --data-dir ./plugin-data
```

- `validate` 不执行插件代码。
- `package` 使用固定时间戳与排序条目，输出可复现。
- `sign` 的摘要排除根级 `plugin.sig`，并排除 `.git`、`node_modules`、测试文件与开发密钥。
- 完整说明见 `docs/download-plugins-sdk.md`。
