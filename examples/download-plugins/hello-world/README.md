# Hello World 下载插件

最小 Yuna 下载插件示例。

```bash
pnpm run plugin:validate -- --dir examples/download-plugins/hello-world
pnpm run plugin:package -- --dir examples/download-plugins/hello-world --out ./dist/hello-world.yunaext
```

安装到 Headless 时默认需要签名；开发环境可使用未签名放行开关或先用 `plugin:keygen` + `plugin:sign` 生成开发签名。
