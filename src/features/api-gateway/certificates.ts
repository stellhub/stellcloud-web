import { createStandardModulePage } from '../../shared/modulePage';

export default createStandardModulePage({
  title: '证书管理',
  subtitle: '管理 TLS 证书、mTLS 信任链、自动续期和证书风险。',
  metrics: [
    { label: '证书', value: '38', tone: 'blue' },
    { label: '自动续期', value: '31', tone: 'green' },
    { label: '即将过期', value: '4', tone: 'orange' },
    { label: '异常证书', value: '1', tone: 'red' },
  ],
  tableTitle: '证书资产',
  table: {
    columns: ['域名', '类型', '过期时间', '签发方', '状态'],
    rows: [
      ['api.stellhub.dev', 'TLS', '2026-09-18', 'LetsEncrypt', 'Valid'],
      ['gateway.internal', 'mTLS', '2026-08-02', 'Internal CA', 'Valid'],
      ['logs.stellhub.dev', 'TLS', '2026-06-19', 'LetsEncrypt', 'Expiring'],
      ['config.stellhub.dev', 'TLS', '2026-05-30', 'Manual CA', 'Review'],
    ],
  },
  actions: ['上传证书', '自动续期', '轮换证书', '风险扫描'],
});
