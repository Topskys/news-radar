import createPreset from 'conventional-changelog-conventionalcommits';

/**
 * CHANGELOG 生成配置：沿用 Conventional Commits 规范，只把分组标题与类型映射改为中文。
 * effect: bump 参与版本号建议；changelog 仅写入日志；hidden 则不展示。
 */
const types = [
  { type: 'feat', section: '新功能', effect: 'bump' },
  { type: 'fix', section: '问题修复', effect: 'bump' },
  { type: 'perf', section: '性能优化', effect: 'bump' },
  { type: 'refactor', section: '重构调整', effect: 'changelog' },
  { type: 'style', section: '样式与体验', effect: 'changelog' },
  { type: 'docs', section: '文档更新', effect: 'changelog' },
  { type: 'ci', section: '持续集成', effect: 'changelog' },
  { type: 'build', section: '构建配置', effect: 'changelog' },
  { type: 'test', section: '测试', effect: 'changelog' },
  { type: 'chore', section: '其他变更', effect: 'changelog' },
  { type: 'revert', section: '回滚', effect: 'bump' },
];

export default createPreset({ types });
