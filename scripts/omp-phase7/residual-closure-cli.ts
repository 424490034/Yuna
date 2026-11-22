import { main } from './residual-closure';

/** 执行残余收口 CLI 并设置退出码。 */
main(process.argv.slice(2)).then((code) => {
  process.exitCode = code;
});
