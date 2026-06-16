import { createStandardModulePage } from '../../shared/modulePage';

export default createStandardModulePage({
  title: '审计日志',
  subtitle: '记录网关配置变更、发布、鉴权拒绝、证书轮换和管理员操作。',
  metrics: [
    { label: '审计事件', value: '4.6K', tone: 'blue' },
    { label: '变更发布', value: '39', tone: 'green' },
    { label: '高风险', value: '6', tone: 'orange' },
    { label: '失败操作', value: '2', tone: 'red' },
  ],
  tableTitle: '审计事件',
  table: {
    columns: ['时间', '操作者', '对象', '动作', '结果'],
    rows: [
      ['11:45:01', 'platform-admin', '/api/pay/**', 'Publish route', 'Success'],
      ['11:32:18', 'security-bot', 'api.stellhub.dev', 'Rotate cert', 'Success'],
      ['11:20:44', 'gateway-admin', 'payment auth', 'Update policy', 'Review'],
      ['10:59:02', 'ops-user', '/api/config/**', 'Rollback route', 'Failed'],
    ],
  },
  actions: ['筛选事件', '导出审计', '创建工单', '查看详情'],
});
