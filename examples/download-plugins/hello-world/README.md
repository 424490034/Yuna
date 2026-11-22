# Hello World 下载插件

最小 Yuna 下载插件示例。

```bash
pnpm run plugin:validate -- --dir examples/download-plugins/hello-world
pnpm run plugin:package -- --dir examples/download-plugins/hello-world --out ./dist/hello-world.yunaext
```

安装到 Headless 时默认需要签名。在临时副本中生成开发密钥并签名，避免把私钥写进仓库：

```bash
cp -r examples/download-plugins/hello-world ./hello-world
pnpm run plugin:keygen -- --out ./hello-world --key-id example-key
pnpm run plugin:sign -- --dir ./hello-world \
  --key ./hello-world/private-key.pem --key-id example-key
pnpm run plugin:validate -- --dir ./hello-world \
  --trusted-keys ./hello-world/trusted-keys.json
pnpm run plugin:package -- --dir ./hello-world --out ./dist/hello-world.yunaext
```

`src/server/__tests__/pluginSdkHeadless.test.ts` 覆盖签名包通过 Headless 清单与签名校验、篡改后拒绝安装。
