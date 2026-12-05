/**
 * conventionalValidationCore 测试 — scope、摘要、类型一致性、filler 与中文正文
 */
import {
  SUMMARY_HARD_MAX,
  SUMMARY_RECOMMENDED_MAX,
  validateCommitMessage,
} from '../conventionalValidationCore';

/** 基础校验输入（聚焦被测字段） */
const base = { type: 'feat', subject: '新增提交信息校验能力' };

describe('validateCommitMessage scope', () => {
  it.each([
    ['合法单段小写', 'git', false],
    ['合法两段小写', 'core/git', false],
    ['超过两段', 'a/b/c', true],
    ['包含大写', 'Core', true],
    ['包含空格', 'a b', true],
    ['包含中文', '核心', true],
    ['包含空段', 'a//b', true],
  ])('%s', (_name, scope, hasError) => {
    const result = validateCommitMessage({ ...base, scope });
    if (hasError) {
      expect(result.errors.length).toBeGreaterThan(0);
    } else {
      expect(result.errors).toEqual([]);
    }
  });

  it('拒绝项目名作为 scope', () => {
    const result = validateCommitMessage({
      ...base,
      scope: 'yuan-platform',
      projectName: 'yuan-platform',
    });
    expect(result.errors.join('\n')).toContain('项目名');
  });
});

describe('validateCommitMessage summary', () => {
  it('建议长度内不产生长度告警', () => {
    const result = validateCommitMessage({
      ...base,
      subject: '新'.repeat(SUMMARY_RECOMMENDED_MAX),
    });
    expect(result.warnings.some((item) => item.includes('建议长度'))).toBe(false);
  });

  it('超过建议长度给出告警但不阻断', () => {
    const result = validateCommitMessage({
      ...base,
      subject: '新'.repeat(SUMMARY_RECOMMENDED_MAX + 1),
    });
    expect(result.warnings.some((item) => item.includes('建议长度'))).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it('超过硬性上限给出阻断错误', () => {
    const result = validateCommitMessage({
      ...base,
      subject: '新'.repeat(SUMMARY_HARD_MAX + 1),
    });
    expect(result.errors.some((item) => item.includes('硬性上限'))).toBe(true);
  });

  it('结尾标点给出告警', () => {
    const result = validateCommitMessage({ ...base, subject: '补齐校验。' });
    expect(result.warnings.some((item) => item.includes('标点'))).toBe(true);
  });

  it('空摘要给出阻断错误', () => {
    const result = validateCommitMessage({ ...base, subject: '   ' });
    expect(result.errors.join('\n')).toContain('摘要');
  });

  it('CJK/韩文/越南语按字符计数不触发硬限', () => {
    const subjects = [
      '提交信息校验'.repeat(10),
      '커밋 메시지 검증'.repeat(5),
      'Cập nhật quy tắc kiểm tra'.repeat(3),
    ];
    for (const subject of subjects) {
      const result = validateCommitMessage({ ...base, subject });
      expect(result.errors.some((item) => item.includes('硬性上限'))).toBe(false);
    }
  });
});

describe('validateCommitMessage 类型与改动文件一致性', () => {
  it('docs 未涉及文档文件给告警', () => {
    const result = validateCommitMessage({
      type: 'docs',
      subject: '更新说明',
      changedFiles: ['src/a.ts'],
    });
    expect(result.warnings.join('\n')).toContain('文档');
  });

  it('test 未涉及测试文件给告警', () => {
    const result = validateCommitMessage({
      type: 'test',
      subject: '补充用例',
      changedFiles: ['src/a.ts'],
    });
    expect(result.warnings.join('\n')).toContain('测试');
  });

  it('style 含非格式化代码变更给告警', () => {
    const result = validateCommitMessage({
      type: 'style',
      subject: '调整空格',
      changedFiles: [{ path: 'src/a.ts', formattingOnly: false }],
    });
    expect(result.warnings.join('\n')).toContain('非格式化');
  });

  it('refactor 新建文件给告警', () => {
    const result = validateCommitMessage({
      type: 'refactor',
      subject: '重构校验流程',
      changedFiles: [{ path: 'src/new.ts', status: 'added' }],
    });
    expect(result.warnings.join('\n')).toContain('新增文件');
  });

  it('类型与文件一致时不产生这些告警', () => {
    expect(
      validateCommitMessage({
        type: 'docs',
        subject: '更新说明',
        changedFiles: ['README.md'],
      }).warnings,
    ).toEqual([]);
    expect(
      validateCommitMessage({
        type: 'test',
        subject: '补充用例',
        changedFiles: ['src/a.test.ts'],
      }).warnings,
    ).toEqual([]);
  });
});

describe('validateCommitMessage filler/meta', () => {
  it.each(['更新', '修改代码', '更新文档', 'update', 'wip'])(
    '笼统摘要给出告警：%s',
    (subject) => {
      const result = validateCommitMessage({ type: 'chore', subject });
      expect(result.warnings.join('\n')).toContain('笼统');
    },
  );

  it('具体摘要不误报 filler', () => {
    expect(
      validateCommitMessage({ type: 'feat', subject: '新增提交信息归一化能力' })
        .warnings,
    ).toEqual([]);
  });
});

describe('validateCommitMessage 中文正文', () => {
  it('纯中文正文不因英文时态误报', () => {
    const result = validateCommitMessage({
      type: 'feat',
      subject: '新增提交信息校验能力',
      body: '本次变更补充了提交信息校验，纯中文描述不应被英文时态规则误判。',
      changedFiles: ['src/main/utils/git/conventionalValidationCore.ts'],
    });
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
  });
});

describe('validateCommitMessage 类型集合参数化', () => {
  it('默认七类之外的类型给出错误', () => {
    const result = validateCommitMessage({ type: 'build', subject: '更新构建配置' });
    expect(result.errors.join('\n')).toContain('未知');
  });

  it('允许下游扩展类型集合', () => {
    const result = validateCommitMessage({
      type: 'build',
      subject: '更新构建配置',
      allowedTypes: ['build'],
    });
    expect(result.errors).toEqual([]);
  });
});
