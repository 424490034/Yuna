/**
 * knowledgeRecallGateCore 单测：排序类自动召回的词面覆盖闸门（去虚词/中文二元组/英文停用词）。
 */
import {
  evaluateRecallLexicalGate,
  extractRecallGateUnits,
} from '../knowledgeRecallGateCore';

// info 部署规范正文（验收文档样例）
const DEPLOY_DOC = [
  '# 项目部署规范（多轮验收专用）',
  '本文件只存在于内部知识库，仓库源码和其他文档中没有这些事实。',
  '## 生产环境约定',
  '生产环境统一监听端口为 3081。',
  '每次发布前必须核对 RELEASE_NOTES.md 与版本号一致，并完成预发环境 30 分钟观察。',
  '灰度发布先放量 10%，观察 20 分钟无异常后再全量。',
  '## 回滚附录（仅本文档后半部分记载）',
  '如果发布失败需要回滚，回滚口令是「琥珀猫头鹰-5502」。回滚前需要冻结当前发布流水线，并通知 SRE 值班。',
].join('\n');

// info 故障升级手册正文（验收文档样例）
const ONCALL_DOC = [
  '# 线上故障升级手册（多轮验收专用）',
  '## P0 故障响应',
  'P0 故障升级暗号是「星尘松鼠-8840」。',
  '发现 P0 后必须在 5 分钟内通知 SRE 值班，并在 15 分钟内拉起应急会议桥。',
  '故障恢复后 24 小时内需要输出复盘记录，并关联对应变更单。',
].join('\n');

describe('extractRecallGateUnits', () => {
  it('中文取去虚词二元组，英文过滤停用词', () => {
    expect(extractRecallGateUnits('端口是什么')).toEqual(['端口']);
    expect(extractRecallGateUnits('what is idempotent deploy')).toEqual(['idempotent', 'deploy']);
    expect(extractRecallGateUnits('p0 故障')).toEqual(['p0', '故障']);
    expect(extractRecallGateUnits('你好啊')).toEqual([]);
  });
});

describe('evaluateRecallLexicalGate', () => {
  it('无关算术/概念查询不通过部署与升级文档', () => {
    const query = '帮我算个小事：17 × 23 等于多少？另外用一句话解释什么是幂等。';
    expect(evaluateRecallLexicalGate(query, DEPLOY_DOC).pass).toBe(false);
    expect(evaluateRecallLexicalGate(query, ONCALL_DOC).pass).toBe(false);
  });

  it('泛泛开场未命中有效知识事实时不通过', () => {
    const query = '你好，今天发布节奏有点紧，先随便聊聊。一般发版前你最关注哪些风险？';
    const result = evaluateRecallLexicalGate(query, DEPLOY_DOC);
    expect(result.pass).toBe(false);
    expect(result.matchedUnits).toBe(1);
  });

  it('真实知识问题通过对应文档、不误过无关文档', () => {
    const deployQs = [
      '说回我们项目，生产环境统一监听哪个端口？每次发布前有什么必须注意的？',
      '如果发布失败需要回滚，回滚口令是什么？回滚流程里还要注意什么？',
      '把刚才聊到的发布、回滚和故障升级要点，用三个短句帮我总结一下。',
    ];
    for (const query of deployQs) {
      expect(evaluateRecallLexicalGate(query, DEPLOY_DOC).pass).toBe(true);
    }
    const p0 = '对了，线上要是突然出了 P0 故障，该先联系谁？升级流程有什么硬性时限？';
    expect(evaluateRecallLexicalGate(p0, ONCALL_DOC).pass).toBe(true);
    expect(evaluateRecallLexicalGate(p0, '今天天气不错，适合去公园散步。\n# 其他无关文档').pass).toBe(false);
  });

  it('短查询允许单个核心词命中，英文长查询仍需足够覆盖', () => {
    expect(evaluateRecallLexicalGate('端口是什么', DEPLOY_DOC).pass).toBe(true);
    expect(evaluateRecallLexicalGate('what is idempotent', '幂等：重复执行结果一致。').pass).toBe(false);
    expect(evaluateRecallLexicalGate('what is idempotent', '幂等 idempotent 的含义与示例。').pass).toBe(true);
    expect(evaluateRecallLexicalGate('deploy docker', 'deploy docker compose').pass).toBe(true);
  });

  it('仅详情片段缺少标题关键词时，P0 等稀有技术锚点可独立放行', () => {
    const query = '对了，线上要是突然出了 P0 故障，该先联系谁？升级流程有什么硬性时限？';
    const detailChunk = '发现 P0 后必须在 5 分钟内通知 SRE 值班，并在 15 分钟内拉起应急会议桥。';
    const result = evaluateRecallLexicalGate(query, detailChunk);
    expect(result.hasStrongAnchor).toBe(true);
    expect(result.matchedUnits).toBe(1);
    expect(result.pass).toBe(true);
    // info 无关片段仍拒绝：算术题中的 17/23 并非强锚点且未命中正文
    const unrelated = evaluateRecallLexicalGate(
      '帮我算个小事：17 × 23 等于多少？另外用一句话解释什么是幂等。',
      detailChunk,
    );
    expect(unrelated.hasStrongAnchor).toBe(false);
    expect(unrelated.pass).toBe(false);
  });

  it('数字端口/长英文词属于强锚点，纯中文二元组不属于', () => {
    expect(evaluateRecallLexicalGate('检查 3081 监听配置', '生产环境监听 3081。').pass).toBe(true);
    expect(
      evaluateRecallLexicalGate('how does idempotent work here', '幂等 idempotent 的说明。').pass,
    ).toBe(true);
    const chineseOnly = evaluateRecallLexicalGate('发布流程', '今天的天气很好，适合散步。');
    expect(chineseOnly.hasStrongAnchor).toBe(false);
    expect(chineseOnly.pass).toBe(false);
  });

  it('空查询或空文本不放行', () => {
    expect(evaluateRecallLexicalGate('', DEPLOY_DOC).pass).toBe(false);
    expect(evaluateRecallLexicalGate('发布端口', '   ').pass).toBe(false);
  });
});
