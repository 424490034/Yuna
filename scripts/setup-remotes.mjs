/**
 * 远程仓库一键配置脚本（跨平台）
 *
 * 作用：clone 仓库后执行一次，自动配置 gitee / github / all 三个远程
 * 用法：node scripts/setup-remotes.mjs
 *       pnpm run setup:remotes
 *
 * 交互式输入 Gitee/GitHub 仓库地址（提供默认值，直接回车即可）
 */

import { execSync } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';

/* 默认仓库地址（可通过参数覆盖） */
const DEFAULT_GITEE = 'https://gitee.com/xl424490034/yuan-platform.git';
const DEFAULT_GITHUB = 'https://github.com/424490034/yuan-platform.git';

/**
 * 执行 git 命令并返回输出
 * @param {string} cmd - git 命令
 * @returns {string} 输出内容
 */
function git(cmd) {
  try {
    return execSync(`git ${cmd}`, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
  } catch (e) {
    return '';
  }
}

/**
 * 交互式询问（带默认值）
 * @param {string} prompt - 提示语
 * @param {string} defaultValue - 默认值
 * @returns {Promise<string>} 用户输入
 */
async function ask(prompt, defaultValue) {
  const rl = createInterface({ input: stdin, output: stdout });
  const answer = await rl.question(`${prompt}（默认 ${defaultValue}）: `);
  rl.close();
  return answer.trim() || defaultValue;
}

/**
 * 主流程
 */
async function main() {
  console.log('🔧 远程仓库配置工具\n');
  console.log('本脚本会为您配置以下远程仓库：');
  console.log('  - gitee  : 国内访问');
  console.log('  - github : CI 主平台');
  console.log('  - all    : 聚合 push url（一次 push 两边都推）\n');

  /* 检查是否在 git 仓库内 */
  const isRepo = git('rev-parse --is-inside-work-tree');
  if (isRepo !== 'true') {
    console.error('❌ 当前目录不是 git 仓库，请先 clone 仓库后再执行。');
    process.exit(1);
  }

  /* 交互式获取仓库地址 */
  const giteeUrl = await ask('请输入 Gitee 仓库地址', DEFAULT_GITEE);
  const githubUrl = await ask('请输入 GitHub 仓库地址', DEFAULT_GITHUB);

  console.log('\n📦 配置远程仓库...\n');

  /* 配置 gitee 远程 */
  const existingGitee = git('remote get-url gitee');
  if (existingGitee) {
    git(`remote set-url gitee ${giteeUrl}`);
    console.log(`✅ gitee 已更新: ${giteeUrl}`);
  } else {
    git(`remote add gitee ${giteeUrl}`);
    console.log(`✅ gitee 已添加: ${giteeUrl}`);
  }

  /* 配置 github 远程 */
  const existingGithub = git('remote get-url github');
  if (existingGithub) {
    git(`remote set-url github ${githubUrl}`);
    console.log(`✅ github 已更新: ${githubUrl}`);
  } else {
    git(`remote add github ${githubUrl}`);
    console.log(`✅ github 已添加: ${githubUrl}`);
  }

  /* 配置 all 聚合远程（先删后建，避免重复 push url） */
  git('remote remove all');
  git(`remote add all ${giteeUrl}`);
  git(`remote set-url --add --push all ${giteeUrl}`);
  git(`remote set-url --add --push all ${githubUrl}`);
  console.log(`✅ all 已配置（push → gitee + github）`);

  /* 输出最终配置 */
  console.log('\n📋 当前远程配置：\n');
  console.log(git('remote -v'));

  console.log('\n🎉 配置完成！');
  console.log('\n常用命令：');
  console.log('  git push all      # 同时推送 GitHub 与 Gitee');
  console.log('  git push github   # 仅推送 GitHub');
  console.log('  git push gitee    # 仅推送 Gitee');
  console.log('  git push all --tags  # 推送标签\n');
}

await main();
