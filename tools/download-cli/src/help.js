import { CLI_NAME, CLI_VERSION } from './constants.js';

// 全局帮助文本
export const HELP_TEXT = `${CLI_NAME} ${CLI_VERSION} - Yuna 下载中心本地 CLI 客户端

用法：
  ${CLI_NAME} <命令> [参数] [选项]

命令：
  add <source...>        添加下载任务（URL / magnet / .torrent 文件）
  list                   列出下载任务
  status <gid...>        查看任务详情
  watch --stats          以 NDJSON 流式输出任务统计
  pause <gid...>         暂停任务
  resume <gid...>        恢复任务
  remove <gid...>        移除任务
  pair                   设备码配对 Headless/远程服务
  pair pending           查看待批准配对请求（管理员）
  pair approve <id>      批准配对请求（管理员）
  pair deny <id>         拒绝配对请求（管理员）
  install                探测 shell 并输出/执行安全安装步骤
  help [命令]            查看帮助

连接选项：
  --host <host>          服务主机，默认 127.0.0.1
  --port <port>          服务端口，默认自动发现，回退 14520 / 13114
  --remote               启用远程模式（默认 HTTPS + MDXP）
  --mdxp                 使用 MDXP JSON-RPC 接口
  --protocol <http|https> 连接协议，远程默认 https
  --allow-insecure       显式允许远程明文 HTTP
  --token <token>        访问 token（不建议，可能进入 shell 历史）
  --token-stdin          从 stdin 读取 token
  --config <path>        用户配置，默认 ~/.yuna-download-cli.json
  --endpoint-file <path> 应用约定 endpoint 文件
  --timeout <ms>         请求超时，默认 15000
  --json                 以 JSON 输出
  -h, --help             查看帮助
  -v, --version          查看版本

示例：
  ${CLI_NAME} add https://example.com/file.iso --dir ~/Downloads
  ${CLI_NAME} add "magnet:?xt=urn:btih:..." --dir ~/Downloads
  ${CLI_NAME} add ./ubuntu.torrent --dir ~/Downloads
  ${CLI_NAME} list --status active
  ${CLI_NAME} watch --stats --interval 500
  ${CLI_NAME} pause <gid>
  ${CLI_NAME} pair --remote --host nas.local --port 17800
  ${CLI_NAME} pair pending --remote --host nas.local --port 17800
  ${CLI_NAME} pair approve <requestId> --remote --host nas.local --port 17800
  ${CLI_NAME} install --apply

运行 ${CLI_NAME} help <命令> 查看命令级帮助。
`;

// 命令级帮助文本
export const COMMAND_HELP = {
  add: `用法：${CLI_NAME} add <source...> [选项]

下载源：
  URL                    http/https/ftp 链接
  magnet:?xt=...         磁力链接
  ./file.torrent         本地种子文件

选项：
  --dir <path>           下载目录
  --out <name>           输出文件名，仅 URL，可重复，数量需与 URL 一致
  --duplicate-policy <reuse|create-copy|use-existing>
  --json                 以 JSON 输出 GID 列表
`,

  list: `用法：${CLI_NAME} list [选项]

选项：
  --status <all|active|waiting|stopped>  状态过滤，默认 all
  --json                                 输出原始任务数组
`,

  status: `用法：${CLI_NAME} status <gid...> [选项]

输出任务详情 JSON。支持一次查询多个 GID。
`,

  watch: `用法：${CLI_NAME} watch --stats [选项]

选项：
  --stats                必填，输出 NDJSON 统计流
  --interval <ms>        轮询间隔，默认 1000，最小 100
  --duration <ms>        运行指定时长后退出
  --once                 输出一行后退出
`,

  pause: `用法：${CLI_NAME} pause <gid...>

暂停一个或多个任务。任一任务失败时退出码非 0。
`,

  resume: `用法：${CLI_NAME} resume <gid...>

恢复一个或多个任务。任一任务失败时退出码非 0。
`,

  remove: `用法：${CLI_NAME} remove <gid...>

移除一个或多个任务。任一任务失败时退出码非 0。
`,

  pair: `用法：${CLI_NAME} pair [子命令] [选项]

无子命令时通过设备码配对 Headless/远程服务，成功后把 host/port/protocol/token 写入用户配置。
管理员子命令需要操作员令牌或管理员会话：

  pair pending           查看待批准配对请求
  pair approve <id>      批准配对请求
  pair deny <id>         拒绝配对请求

选项：
  --remote               远程模式，默认 HTTPS
  --host <host>          服务主机
  --port <port>          服务端口，默认 17800
  --protocol <http|https>
  --allow-insecure       显式允许明文 HTTP
  --config <path>        写入的用户配置路径
  --json                 以 JSON 输出
`,

  install: `用法：${CLI_NAME} install [选项]

探测 Windows PowerShell/CMD 与 bash/zsh 等 shell，输出不会破坏 PATH 的安全安装步骤。
默认只打印步骤；加 --apply 执行全局链接。

选项：
  --manager <npm|pnpm>   指定包管理器，默认自动探测
  --apply                执行全局链接
  --json                 以 JSON 输出安装计划
`,
};

// 输出帮助文本
export function printHelp(write, command) {
  if (command && COMMAND_HELP[command]) {
    write(COMMAND_HELP[command]);
    return;
  }
  write(HELP_TEXT);
}
