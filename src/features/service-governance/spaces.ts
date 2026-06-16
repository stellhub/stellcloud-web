import { createStandardModulePage } from '../../shared/modulePage';

export default createStandardModulePage({
  title: '实例空间',
  subtitle: '按环境、集群、命名空间隔离服务实例，承载多租户和多环境治理边界。',
  metrics: [
    { label: '命名空间', value: '32', tone: 'blue' },
    { label: '生产空间', value: '8', tone: 'green' },
    { label: '同步延迟', value: '420ms', tone: 'orange' },
    { label: '冲突空间', value: '1', tone: 'red' },
  ],
  tableTitle: '实例空间',
  table: {
    columns: ['空间', '环境', '服务数', '实例数', '状态'],
    rows: [
      ['prod-cn-east', 'prod', '46', '420', 'Active'],
      ['prod-cn-north', 'prod', '38', '337', 'Active'],
      ['staging-core', 'staging', '31', '126', 'Active'],
      ['dev-sandbox', 'dev', '21', '88', 'Conflict'],
    ],
  },
  actions: ['创建空间', '同步实例', '空间授权', '迁移服务'],
});
