import { main } from './acceptance';

/** 执行验收 CLI 并设置退出码。 */
main(process.argv.slice(2)).then((code) => {
  process.exitCode = code;
});
