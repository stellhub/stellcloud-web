import { createStandardModulePage } from '../../shared/modulePage';

export default createStandardModulePage({
  title: '鉴权规则',
  subtitle: '配置 JWT、AK/SK、mTLS、OAuth2、IP 白名单和细粒度访问策略。',
  metrics: [
    { label: '鉴权策略', value: '67', tone: 'blue' },
    { label: 'JWT 路由', value: '91', tone: 'green' },
    { label: '待审计', value: '8', tone: 'orange' },
    { label: '拒绝请求', value: '203', tone: 'red' },
  ],
  tableTitle: '鉴权策略',
  table: {
    columns: ['路由', '认证方式', '授权范围', '失败策略', '状态'],
    rows: [
      ['/api/order/**', 'JWT', 'order:read/write', 'Reject', 'Enabled'],
      ['/api/pay/**', 'mTLS', 'payment:write', 'Reject', 'Enabled'],
      ['/api/logs/**', 'JWT', 'logs:read', 'Audit', 'Enabled'],
      ['/api/config/**', 'AK/SK', 'config:admin', 'Reject', 'Review'],
    ],
  },
  actions: ['新增策略', '绑定身份源', '验证 Token', '审计拒绝'],
});
