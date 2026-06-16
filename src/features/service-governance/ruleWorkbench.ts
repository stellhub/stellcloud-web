import { findBackend } from '../../app/backendDirectory';
import { normalizeError, requestBackend } from '../../app/httpClient';
import { escapeAttribute, escapeHtml } from '../../shared/html';
import type { HttpMethod, MetricTone, ModulePage, ModulePageDefinition } from '../../shared/types';

type RuleStatus = 'DRAFT' | 'PUBLISHED' | 'DISABLED' | 'REVIEW';
type RemoteState = 'idle' | 'loading' | 'ready' | 'error';

interface RuleSummary {
  id: string;
  instanceSpaceId: string;
  applicationId: string;
  ruleCode: string;
  ruleName: string;
  ruleType: string;
  sourceFormat: string;
  runtimeFormat: string;
  checksum?: string;
  priority: number;
  enabled: boolean;
  status: RuleStatus;
  draftVersion?: number;
  latestReleaseId?: string;
  description: string;
  tags: unknown[];
  createdBy: string;
  updatedBy: string;
  createdAt?: string;
  updatedAt?: string;
  publishedAt?: string;
  cueSource?: string;
  runtimeSnapshotJson?: Record<string, unknown>;
}

interface RuleAggregate {
  rule: RuleSummary;
  detail: Record<string, unknown>;
}

interface RuleListResponse {
  records: RuleAggregate[];
}

interface ReleaseSummary {
  id: string;
  instanceSpaceId: string;
  applicationId: string;
  releaseVersion: number;
  releaseName: string;
  releaseStatus: string;
  itemCount: number;
  publishRecordCount: number;
  failedPublishRecordCount: number;
  retryCount: number;
  maxRetryCount: number;
  createdBy: string;
  publishedBy: string;
  createdAt: string;
  publishedAt?: string;
  updatedAt: string;
}

interface ReleasePageResponse {
  content: ReleaseSummary[];
}

interface DryRunResponse {
  errors: string[];
  warnings: string[];
  explain: string[];
  rules: Array<{
    ruleId: string;
    ruleType: string;
    ruleCode: string;
    ruleName: string;
    checksum?: string;
    errors: string[];
    warnings: string[];
    explain: string[];
  }>;
}

interface ValidationIssue {
  field: string;
  message: string;
}

interface RulePageOptions {
  endpoint: 'routes' | 'breakers' | 'rate-limits' | 'auth';
  ruleType: 'ROUTE' | 'BREAKER' | 'RATE_LIMIT' | 'AUTH';
  title: string;
  subtitle: string;
  tableTitle: string;
  createDetail(): Record<string, unknown>;
  detailSummary(detail: Record<string, unknown>): string;
}

const appIdStorageKey = 'stellcloud.current-app-id.v1';
const userNameStorageKey = 'stellcloud.current-user-name.v1';
const defaultAppId = 'stellhub.core.middleware.stellcloud.admin';
const defaultUserName = 'xiaoy';
const defaultInstanceSpaceId = 'default';
const defaultTenantId = 'tenant-a';

export function createGovernanceRulePage(options: RulePageOptions): ModulePage {
  const storageKey = `stellcloud.orbit.${options.endpoint}.records.v1`;
  const selectedRuleStorageKey = `stellcloud.orbit.${options.endpoint}.selected-rule.v1`;
  const instanceSpaceStorageKey = 'stellcloud.orbit.instance-space.v1';
  const tenantStorageKey = 'stellcloud.orbit.tenant.v1';
  const envStorageKey = 'stellcloud.orbit.release-env.v1';
  const clusterStorageKey = 'stellcloud.orbit.release-cluster.v1';
  const configGroupStorageKey = 'stellcloud.orbit.config-group.v1';

  let selectedInstanceSpaceId = localStorage.getItem(instanceSpaceStorageKey) ?? defaultInstanceSpaceId;
  let selectedTenantId = localStorage.getItem(tenantStorageKey) ?? defaultTenantId;
  let selectedEnv = localStorage.getItem(envStorageKey) ?? 'prod';
  let selectedCluster = localStorage.getItem(clusterStorageKey) ?? 'default';
  let selectedConfigGroup = localStorage.getItem(configGroupStorageKey) ?? 'governance';
  let records = loadRecords();
  let releases: ReleaseSummary[] = [];
  let selectedRuleId = localStorage.getItem(selectedRuleStorageKey) ?? records[0]?.rule.id ?? '';
  let remoteState: RemoteState = 'idle';
  let remoteError = '';
  let dryRunResult: DryRunResponse | undefined;

  const definition: ModulePageDefinition = {
    title: options.title,
    subtitle: options.subtitle,
    metrics: [],
    tableTitle: options.tableTitle,
    table: { columns: [], rows: [] },
    actions: ['新建规则', '保存草稿', '发布规则', '删除规则'],
  };

  const page: ModulePage = {
    definition,
    renderContext() {
      return `<section class="governance-context-layout" data-governance-context>${renderContextView()}</section>`;
    },
    render() {
      return `<section class="governance-workbench" data-governance-workbench></section>`;
    },
    mount(container) {
      renderContext(container);
      renderWorkbench(container);
      void refreshRemoteData(container);
    },
  };

  return page;

  function renderContext(container: HTMLElement): void {
    const target = container.querySelector<HTMLElement>('[data-governance-context]');

    if (!target) {
      return;
    }

    target.innerHTML = renderContextView();
    bindContextEvents(container);
  }

  function renderWorkbench(container: HTMLElement): void {
    const target = container.querySelector<HTMLElement>('[data-governance-workbench]');

    if (!target) {
      return;
    }

    const selected = getSelectedRule();
    target.innerHTML = `
      ${renderRemoteState()}
      ${renderMetrics()}
      <section class="governance-layout">
        <aside class="panel governance-list-panel">
          <div class="section-heading">
            <div>
              <p class="section-kicker">${escapeHtml(options.ruleType)}</p>
              <h2>${escapeHtml(options.tableTitle)}</h2>
            </div>
            <button class="secondary-action compact-action" type="button" data-rule-action="create">新建规则</button>
          </div>
          <div class="governance-rule-list">
            ${
              records.length > 0
                ? records.map((record) => renderRuleCard(record, record.rule.id === selected.rule.id)).join('')
                : '<div class="empty-state">当前应用暂无治理规则。</div>'
            }
          </div>
        </aside>

        <section class="panel governance-editor-panel">
          ${renderEditor(selected)}
        </section>

        <aside class="panel governance-release-panel">
          ${renderReleasePanel(selected)}
        </aside>
      </section>
    `;

    bindWorkbenchEvents(container);
  }

  function bindContextEvents(container: HTMLElement): void {
    container.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-governance-context-field]').forEach((field) => {
      field.addEventListener('change', () => {
        selectedInstanceSpaceId = readContextField(container, 'instanceSpaceId') || defaultInstanceSpaceId;
        selectedTenantId = readContextField(container, 'tenantId') || defaultTenantId;
        selectedEnv = readContextField(container, 'env') || 'prod';
        selectedCluster = readContextField(container, 'cluster') || 'default';
        selectedConfigGroup = readContextField(container, 'configGroup') || 'governance';
        saveContext();
        records = records.map((record) => ({
          ...record,
          rule: {
            ...record.rule,
            instanceSpaceId: selectedInstanceSpaceId,
            applicationId: getCurrentAppId(),
          },
        }));
        saveRecords();
        renderContext(container);
        renderWorkbench(container);
        void refreshReleases(container);
      });
    });
  }

  function bindWorkbenchEvents(container: HTMLElement): void {
    container.querySelectorAll<HTMLElement>('[data-rule-select]').forEach((item) => {
      item.addEventListener('click', () => {
        selectedRuleId = item.dataset.ruleSelect ?? selectedRuleId;
        localStorage.setItem(selectedRuleStorageKey, selectedRuleId);
        renderWorkbench(container);
        void loadRuleDetail(container, selectedRuleId);
      });
    });

    container.querySelector<HTMLButtonElement>('[data-rule-action="create"]')?.addEventListener('click', () => {
      const record = createBlankAggregate();
      records = [record, ...records];
      selectedRuleId = record.rule.id;
      dryRunResult = undefined;
      saveRecords();
      localStorage.setItem(selectedRuleStorageKey, selectedRuleId);
      renderWorkbench(container);
    });

    container.querySelector<HTMLButtonElement>('[data-rule-action="save"]')?.addEventListener('click', () => {
      void saveRule(container);
    });

    container.querySelector<HTMLButtonElement>('[data-rule-action="delete"]')?.addEventListener('click', () => {
      void deleteRule(container);
    });

    container.querySelector<HTMLButtonElement>('[data-release-action="dry-run"]')?.addEventListener('click', () => {
      void dryRunRelease(container);
    });

    container.querySelector<HTMLButtonElement>('[data-release-action="publish"]')?.addEventListener('click', () => {
      void publishRelease(container);
    });
  }

  async function refreshRemoteData(container: HTMLElement): Promise<void> {
    remoteState = 'loading';
    remoteError = '';
    renderWorkbench(container);

    try {
      const [ruleResponse, releaseResponse] = await Promise.all([
        requestOrbitApi<RuleListResponse>(`/rules/${options.endpoint}`),
        requestOrbitApi<ReleasePageResponse>(`/rule-releases?${buildReleaseQuery().toString()}`),
      ]);
      records = ruleResponse.records.map(normalizeAggregate);
      releases = releaseResponse.content ?? [];
      selectedRuleId = records.find((record) => record.rule.id === selectedRuleId)?.rule.id ?? records[0]?.rule.id ?? '';
      remoteState = 'ready';
      saveRecords();
      localStorage.setItem(selectedRuleStorageKey, selectedRuleId);
    } catch (error) {
      remoteState = 'error';
      remoteError = `加载 StellOrbit 控制面失败，当前展示本地缓存：${normalizeError(error)}`;
    }

    renderWorkbench(container);
  }

  async function refreshReleases(container: HTMLElement): Promise<void> {
    try {
      const response = await requestOrbitApi<ReleasePageResponse>(`/rule-releases?${buildReleaseQuery().toString()}`);
      releases = response.content ?? [];
      remoteState = 'ready';
      remoteError = '';
    } catch (error) {
      remoteState = 'error';
      remoteError = `加载发布记录失败：${normalizeError(error)}`;
    }

    renderWorkbench(container);
  }

  async function loadRuleDetail(container: HTMLElement, ruleId: string): Promise<void> {
    if (isLocalRule(ruleId)) {
      return;
    }

    try {
      const response = await requestOrbitApi<RuleAggregate>(`/rules/${options.endpoint}/${encodeURIComponent(ruleId)}`);
      upsertRecord(normalizeAggregate(response));
      remoteState = 'ready';
      remoteError = '';
    } catch (error) {
      remoteState = 'error';
      remoteError = `加载规则详情失败：${normalizeError(error)}`;
    }

    renderWorkbench(container);
  }

  async function saveRule(container: HTMLElement): Promise<void> {
    const draft = readRuleFromForm(container);
    const issues = validateRule(draft);

    if (issues.length > 0) {
      renderValidation(container, issues);
      return;
    }

    try {
      const method: HttpMethod = isLocalRule(draft.rule.id) ? 'POST' : 'PATCH';
      const path = method === 'POST' ? `/rules/${options.endpoint}` : `/rules/${options.endpoint}/${encodeURIComponent(draft.rule.id)}`;
      const saved = await requestOrbitApi<RuleAggregate>(path, method, toRulePayload(draft));
      upsertRecord(normalizeAggregate(saved));
      dryRunResult = undefined;
      remoteState = 'ready';
      remoteError = '';
    } catch (error) {
      remoteState = 'error';
      remoteError = `保存规则失败，未写入 StellOrbit：${normalizeError(error)}`;
    }

    renderWorkbench(container);
  }

  async function deleteRule(container: HTMLElement): Promise<void> {
    const selected = readRuleFromForm(container);
    const confirmed = window.confirm(`确认删除规则 ${selected.rule.ruleName || selected.rule.ruleCode}？`);

    if (!confirmed) {
      return;
    }

    try {
      if (!isLocalRule(selected.rule.id)) {
        await requestOrbitApi<void>(`/rules/${options.endpoint}/${encodeURIComponent(selected.rule.id)}`, 'DELETE');
      }
      records = records.filter((record) => record.rule.id !== selected.rule.id);
      selectedRuleId = records[0]?.rule.id ?? '';
      saveRecords();
      localStorage.setItem(selectedRuleStorageKey, selectedRuleId);
      remoteState = 'ready';
      remoteError = '';
    } catch (error) {
      remoteState = 'error';
      remoteError = `删除规则失败，未写入 StellOrbit：${normalizeError(error)}`;
    }

    renderWorkbench(container);
  }

  async function dryRunRelease(container: HTMLElement): Promise<void> {
    const selected = readRuleFromForm(container);
    const issues = validateRule(selected);

    if (issues.length > 0) {
      renderValidation(container, issues);
      return;
    }

    try {
      dryRunResult = await requestOrbitApi<DryRunResponse>('/rule-releases/dry-run', 'POST', buildReleasePayload(selected));
      remoteState = 'ready';
      remoteError = '';
    } catch (error) {
      remoteState = 'error';
      remoteError = `Dry-run 失败：${normalizeError(error)}`;
    }

    renderWorkbench(container);
  }

  async function publishRelease(container: HTMLElement): Promise<void> {
    const selected = readRuleFromForm(container);
    const issues = validateRule(selected);

    if (issues.length > 0) {
      renderValidation(container, issues);
      return;
    }

    if (isLocalRule(selected.rule.id)) {
      renderValidation(container, [{ field: 'ruleCode', message: '请先保存草稿，再发布规则。' }]);
      return;
    }

    const confirmed = await confirmRelease(selected);

    if (!confirmed) {
      return;
    }

    try {
      const release = await requestOrbitApi<ReleaseSummary>('/rule-releases', 'POST', buildReleasePayload(selected));
      releases = [release, ...releases];
      upsertRecord({
        ...selected,
        rule: {
          ...selected.rule,
          status: 'PUBLISHED',
          latestReleaseId: release.id,
          publishedAt: release.publishedAt ?? createTimestamp(),
        },
      });
      dryRunResult = undefined;
      remoteState = 'ready';
      remoteError = '';
    } catch (error) {
      remoteState = 'error';
      remoteError = `发布规则失败，未写入 StellOrbit：${normalizeError(error)}`;
    }

    renderWorkbench(container);
  }

  function renderContextView(): string {
    return `
      <section class="panel governance-scope-panel">
        <label class="config-field scope-field">
          <span>实例空间</span>
          <input data-governance-context-field="instanceSpaceId" value="${escapeAttribute(selectedInstanceSpaceId)}" />
        </label>
        <label class="config-field scope-field">
          <span>租户</span>
          <input data-governance-context-field="tenantId" value="${escapeAttribute(selectedTenantId)}" />
        </label>
        <label class="config-field scope-field">
          <span>环境</span>
          <select data-governance-context-field="env">
            ${['dev', 'uat', 'pre', 'prod']
              .map((env) => `<option value="${env}" ${env === selectedEnv ? 'selected' : ''}>${env}</option>`)
              .join('')}
          </select>
        </label>
        <label class="config-field scope-field">
          <span>集群</span>
          <input data-governance-context-field="cluster" value="${escapeAttribute(selectedCluster)}" />
        </label>
        <label class="config-field scope-field">
          <span>配置组</span>
          <input data-governance-context-field="configGroup" value="${escapeAttribute(selectedConfigGroup)}" />
        </label>
      </section>
    `;
  }

  function renderRemoteState(): string {
    if (remoteState === 'loading') {
      return `<section class="config-remote-panel is-loading"><span>正在同步 StellOrbit 规则数据...</span></section>`;
    }

    if (remoteState === 'error') {
      return `<section class="config-remote-panel is-error"><span>${escapeHtml(remoteError)}</span></section>`;
    }

    return '';
  }

  function renderMetrics(): string {
    const metrics: Array<{ label: string; value: string; tone: MetricTone }> = [
      { label: '规则数', value: String(records.length), tone: 'blue' },
      { label: '启用中', value: String(records.filter((record) => record.rule.enabled).length), tone: 'green' },
      { label: '草稿', value: String(records.filter((record) => record.rule.status === 'DRAFT').length), tone: 'orange' },
      { label: '已发布', value: String(records.filter((record) => record.rule.status === 'PUBLISHED').length), tone: 'red' },
    ];

    return `
      <section class="metric-grid" aria-label="Governance rule metrics">
        ${metrics
          .map(
            (metric) => `
              <article class="metric-card tone-${metric.tone}">
                <span>${escapeHtml(metric.label)}</span>
                <strong>${escapeHtml(metric.value)}</strong>
              </article>
            `,
          )
          .join('')}
      </section>
    `;
  }

  function renderRuleCard(record: RuleAggregate, active: boolean): string {
    return `
      <button class="config-list-item governance-rule-card ${active ? 'is-active' : ''}" type="button" data-rule-select="${escapeAttribute(record.rule.id)}">
        <div>
          <strong>${escapeHtml(record.rule.ruleName)}</strong>
          <span>${escapeHtml(record.rule.ruleCode)} · ${escapeHtml(options.detailSummary(record.detail))}</span>
        </div>
        <div class="config-list-footer">
          <span class="config-status ${record.rule.status === 'PUBLISHED' ? 'published' : 'draft'}">${escapeHtml(record.rule.status)}</span>
          <span>${record.rule.enabled ? 'Enabled' : 'Disabled'} · P${record.rule.priority}</span>
        </div>
      </button>
    `;
  }

  function renderEditor(record: RuleAggregate): string {
    return `
      <div class="section-heading">
        <div>
          <p class="section-kicker">Rule Editor</p>
          <h2>规则草稿</h2>
        </div>
        <span class="config-status ${record.rule.status === 'PUBLISHED' ? 'published' : 'draft'}">${escapeHtml(record.rule.status)}</span>
      </div>

      <form class="config-form" data-rule-form>
        <input type="hidden" data-rule-field="id" value="${escapeAttribute(record.rule.id)}" />
        <div class="config-field-grid">
          <label class="config-field">
            <span>规则编码</span>
            <input data-rule-field="ruleCode" value="${escapeAttribute(record.rule.ruleCode)}" placeholder="route.checkout" />
          </label>
          <label class="config-field">
            <span>规则名称</span>
            <input data-rule-field="ruleName" value="${escapeAttribute(record.rule.ruleName)}" placeholder="Checkout route" />
          </label>
          <label class="config-field">
            <span>优先级</span>
            <input data-rule-field="priority" type="number" value="${escapeAttribute(String(record.rule.priority))}" />
          </label>
          <label class="config-field">
            <span>启用状态</span>
            <select data-rule-field="enabled">
              <option value="true" ${record.rule.enabled ? 'selected' : ''}>Enabled</option>
              <option value="false" ${record.rule.enabled ? '' : 'selected'}>Disabled</option>
            </select>
          </label>
          <label class="config-field">
            <span>规则状态</span>
            <select data-rule-field="status">
              ${['DRAFT', 'REVIEW', 'PUBLISHED', 'DISABLED']
                .map((status) => `<option value="${status}" ${status === record.rule.status ? 'selected' : ''}>${status}</option>`)
                .join('')}
            </select>
          </label>
          <label class="config-field">
            <span>运行格式</span>
            <select data-rule-field="runtimeFormat">
              ${['JSON', 'YAML', 'PROTOBUF']
                .map(
                  (format) =>
                    `<option value="${format}" ${format === record.rule.runtimeFormat ? 'selected' : ''}>${format}</option>`,
                )
                .join('')}
            </select>
          </label>
        </div>

        <label class="config-field">
          <span>描述</span>
          <input data-rule-field="description" value="${escapeAttribute(record.rule.description)}" placeholder="描述规则目的、影响范围和回滚方式" />
        </label>

        <div class="governance-policy-grid">
          <label class="config-field">
            <span>CUE 源</span>
            <textarea data-rule-field="cueSource" spellcheck="false">${escapeHtml(record.rule.cueSource ?? defaultCueSource(record.rule.ruleCode))}</textarea>
          </label>
          <label class="config-field">
            <span>策略详情 JSON</span>
            <textarea data-rule-field="detailJson" spellcheck="false">${escapeHtml(stringifyJson(record.detail))}</textarea>
          </label>
        </div>

        <label class="config-field">
          <span>标签 JSON</span>
          <input data-rule-field="tags" value="${escapeAttribute(stringifyJson(record.rule.tags))}" />
        </label>
      </form>

      <div class="editor-actions">
        <button class="secondary-action" type="button" data-rule-action="save">保存草稿</button>
        <button class="secondary-action danger-action" type="button" data-rule-action="delete">删除规则</button>
      </div>
      <div data-rule-validation-result></div>
    `;
  }

  function renderReleasePanel(record: RuleAggregate): string {
    const nextVersion = Date.now();

    return `
      <div class="section-heading">
        <div>
          <p class="section-kicker">Rule Release</p>
          <h2>发布治理规则</h2>
        </div>
      </div>

      <form class="config-form governance-release-form">
        <label class="config-field">
          <span>发布名称</span>
          <input data-release-field="releaseName" value="${escapeAttribute(`${record.rule.ruleCode}-release`)}" />
        </label>
        <div class="config-field-grid">
          <label class="config-field">
            <span>发布版本</span>
            <input data-release-field="releaseVersion" type="number" value="${escapeAttribute(String(nextVersion))}" />
          </label>
          <label class="config-field">
            <span>最大重试</span>
            <input data-release-field="maxRetryCount" type="number" value="3" />
          </label>
        </div>
        <label class="config-field">
          <span>发布说明</span>
          <input data-release-field="releaseNote" value="${escapeAttribute(`发布 ${record.rule.ruleName}`)}" />
        </label>
      </form>

      <div class="editor-actions">
        <button class="secondary-action" type="button" data-release-action="dry-run">Dry-run</button>
        <button class="secondary-action publish-action" type="button" data-release-action="publish">发布规则</button>
      </div>

      ${renderDryRunResult()}
      ${renderReleaseList()}
    `;
  }

  function renderDryRunResult(): string {
    if (!dryRunResult) {
      return '';
    }

    const hasErrors = (dryRunResult.errors?.length ?? 0) > 0 || dryRunResult.rules?.some((rule) => rule.errors?.length > 0);

    return `
      <section class="validation-panel ${hasErrors ? 'is-invalid' : 'is-valid'} governance-dry-run">
        <div>
          <p class="section-kicker">Dry-run</p>
          <h3>${hasErrors ? '发布前检查未通过' : '发布前检查通过'}</h3>
        </div>
        <p>${escapeHtml([...(dryRunResult.explain ?? []), ...(dryRunResult.warnings ?? [])].join(' / ') || '规则已完成编译检查。')}</p>
      </section>
    `;
  }

  function renderReleaseList(): string {
    return `
      <section class="governance-release-list">
        <p class="section-kicker">Recent Releases</p>
        ${
          releases.length > 0
            ? releases
                .slice(0, 6)
                .map(
                  (release) => `
                    <article class="governance-release-item">
                      <strong>${escapeHtml(release.releaseName)}</strong>
                      <span>${escapeHtml(release.releaseStatus)} · v${escapeHtml(String(release.releaseVersion))}</span>
                    </article>
                  `,
                )
                .join('')
            : '<div class="empty-state">暂无发布记录。</div>'
        }
      </section>
    `;
  }

  function readRuleFromForm(container: HTMLElement): RuleAggregate {
    const current = getSelectedRule();
    const detailJson = readRuleField(container, 'detailJson') || stringifyJson(current.detail);
    const tagsJson = readRuleField(container, 'tags') || '[]';
    const detail = parseJson(detailJson, current.detail) as Record<string, unknown>;
    const tags = parseJson(tagsJson, current.rule.tags) as unknown[];
    const ruleCode = readRuleField(container, 'ruleCode').trim();

    return {
      rule: {
        ...current.rule,
        id: readRuleField(container, 'id') || current.rule.id,
        instanceSpaceId: selectedInstanceSpaceId,
        applicationId: getCurrentAppId(),
        ruleCode,
        ruleName: readRuleField(container, 'ruleName').trim(),
        sourceFormat: 'CUE',
        runtimeFormat: readRuleField(container, 'runtimeFormat') || 'JSON',
        priority: Number(readRuleField(container, 'priority') || 100),
        enabled: readRuleField(container, 'enabled') === 'true',
        status: normalizeRuleStatus(readRuleField(container, 'status')),
        description: readRuleField(container, 'description').trim(),
        tags: Array.isArray(tags) ? tags : [],
        createdBy: current.rule.createdBy || getCurrentUserName(),
        updatedBy: getCurrentUserName(),
        cueSource: readRuleField(container, 'cueSource') || defaultCueSource(ruleCode),
      },
      detail,
    };
  }

  function validateRule(record: RuleAggregate): ValidationIssue[] {
    const issues: ValidationIssue[] = [];

    if (!record.rule.instanceSpaceId) {
      issues.push({ field: 'instanceSpaceId', message: '实例空间不能为空。' });
    }

    if (!record.rule.applicationId) {
      issues.push({ field: 'applicationId', message: '应用 ID 不能为空。' });
    }

    if (!record.rule.ruleCode) {
      issues.push({ field: 'ruleCode', message: '规则编码不能为空。' });
    }

    if (!record.rule.ruleName) {
      issues.push({ field: 'ruleName', message: '规则名称不能为空。' });
    }

    if (!record.rule.cueSource?.trim()) {
      issues.push({ field: 'cueSource', message: 'CUE 源不能为空。' });
    }

    if (!isValidJson(readTextAreaValue('detailJson'))) {
      issues.push({ field: 'detailJson', message: '策略详情必须是合法 JSON。' });
    }

    if (!isValidJson(readInputValue('tags'))) {
      issues.push({ field: 'tags', message: '标签必须是合法 JSON 数组。' });
    }

    return issues;
  }

  function renderValidation(container: HTMLElement, issues: ValidationIssue[]): void {
    const target = container.querySelector<HTMLElement>('[data-rule-validation-result]');

    if (!target) {
      return;
    }

    target.innerHTML = `
      <section class="validation-panel is-invalid">
        <div>
          <p class="section-kicker">Rule Check</p>
          <h3>规则校验未通过</h3>
        </div>
        <ul>${issues.map((issue) => `<li>${escapeHtml(issue.field)}：${escapeHtml(issue.message)}</li>`).join('')}</ul>
      </section>
    `;
  }

  function toRulePayload(record: RuleAggregate): Record<string, unknown> {
    return {
      rule: {
        id: isLocalRule(record.rule.id) ? undefined : record.rule.id,
        instanceSpaceId: record.rule.instanceSpaceId,
        applicationId: record.rule.applicationId,
        ruleCode: record.rule.ruleCode,
        ruleName: record.rule.ruleName,
        sourceFormat: record.rule.sourceFormat || 'CUE',
        runtimeFormat: record.rule.runtimeFormat || 'JSON',
        cueSource: record.rule.cueSource || defaultCueSource(record.rule.ruleCode),
        runtimeSnapshotJson: record.rule.runtimeSnapshotJson ?? {},
        checksum: record.rule.checksum,
        priority: record.rule.priority,
        enabled: record.rule.enabled,
        status: record.rule.status,
        draftVersion: record.rule.draftVersion,
        description: record.rule.description,
        tags: record.rule.tags,
        createdBy: record.rule.createdBy || getCurrentUserName(),
        updatedBy: getCurrentUserName(),
      },
      detail: {
        ...record.detail,
        id: isLocalRule(record.rule.id) ? undefined : record.detail.id,
      },
    };
  }

  function buildReleasePayload(record: RuleAggregate): Record<string, unknown> {
    const releaseVersion = Number(readReleaseField('releaseVersion') || Date.now());
    const releaseName = readReleaseField('releaseName') || `${record.rule.ruleCode}-release`;

    return {
      instanceSpaceId: selectedInstanceSpaceId,
      applicationId: getCurrentAppId(),
      releaseVersion,
      releaseName,
      runtimeFormat: record.rule.runtimeFormat || 'JSON',
      idempotencyKey: `${record.rule.ruleCode}-${releaseVersion}`,
      maxRetryCount: Number(readReleaseField('maxRetryCount') || 3),
      ruleIds: [record.rule.id],
      releaseNote: readReleaseField('releaseNote') || `发布 ${record.rule.ruleName}`,
      env: selectedEnv,
      cluster: selectedCluster,
      configGroup: selectedConfigGroup,
      publishedBy: getCurrentUserName(),
    };
  }

  function buildReleaseQuery(): URLSearchParams {
    return new URLSearchParams({
      instanceSpaceId: selectedInstanceSpaceId,
      applicationId: getCurrentAppId(),
      page: '0',
      size: '8',
    });
  }

  async function requestOrbitApi<T>(path: string, method: HttpMethod = 'GET', body?: unknown): Promise<T> {
    const response = await requestBackend(
      findBackend('stellorbit'),
      method,
      path,
      body === undefined ? undefined : JSON.stringify(body),
      undefined,
      orbitHeaders(),
    );
    const text = await response.text();

    if (!response.ok) {
      throw new Error(extractResponseError(text, response.status));
    }

    if (!text.trim()) {
      return undefined as T;
    }

    return JSON.parse(text) as T;
  }

  function orbitHeaders(): Record<string, string> {
    return {
      'X-Stellorbit-Tenant-Id': selectedTenantId,
      'X-Stellorbit-Instance-Space-Id': selectedInstanceSpaceId,
      'X-Stellorbit-Operator': getCurrentUserName(),
      'X-Stellorbit-Roles': 'OPERATOR',
      'X-Stellorbit-Reason': `${options.title} 页面操作`,
    };
  }

  function getSelectedRule(): RuleAggregate {
    return records.find((record) => record.rule.id === selectedRuleId) ?? records[0] ?? createBlankAggregate();
  }

  function upsertRecord(record: RuleAggregate): void {
    const index = records.findIndex((item) => item.rule.id === record.rule.id || item.rule.ruleCode === record.rule.ruleCode);
    records = index >= 0 ? records.map((item, itemIndex) => (itemIndex === index ? record : item)) : [record, ...records];
    selectedRuleId = record.rule.id;
    saveRecords();
    localStorage.setItem(selectedRuleStorageKey, selectedRuleId);
  }

  function normalizeAggregate(record: RuleAggregate): RuleAggregate {
    return {
      rule: {
        ...createBlankAggregate().rule,
        ...record.rule,
        instanceSpaceId: record.rule.instanceSpaceId || selectedInstanceSpaceId,
        applicationId: record.rule.applicationId || getCurrentAppId(),
        sourceFormat: record.rule.sourceFormat || 'CUE',
        runtimeFormat: record.rule.runtimeFormat || 'JSON',
        priority: Number(record.rule.priority ?? 100),
        enabled: Boolean(record.rule.enabled),
        status: normalizeRuleStatus(record.rule.status),
        tags: Array.isArray(record.rule.tags) ? record.rule.tags : [],
        cueSource: record.rule.cueSource || defaultCueSource(record.rule.ruleCode),
      },
      detail: {
        ...options.createDetail(),
        ...record.detail,
      },
    };
  }

  function createBlankAggregate(): RuleAggregate {
    const id = createLocalRuleId();
    const ruleCode = `${options.endpoint.replace(/s$/, '')}.${Date.now().toString(36)}`;
    return {
      rule: {
        id,
        instanceSpaceId: selectedInstanceSpaceId,
        applicationId: getCurrentAppId(),
        ruleCode,
        ruleName: `${options.title}草稿`,
        ruleType: options.ruleType,
        sourceFormat: 'CUE',
        runtimeFormat: 'JSON',
        priority: 100,
        enabled: true,
        status: 'DRAFT',
        draftVersion: 1,
        description: '',
        tags: ['checkout'],
        createdBy: getCurrentUserName(),
        updatedBy: getCurrentUserName(),
        createdAt: createTimestamp(),
        updatedAt: createTimestamp(),
        cueSource: defaultCueSource(ruleCode),
        runtimeSnapshotJson: {},
      },
      detail: options.createDetail(),
    };
  }

  function loadRecords(): RuleAggregate[] {
    const stored = localStorage.getItem(storageKey);

    if (!stored) {
      return [createDefaultAggregate()];
    }

    try {
      const parsed = JSON.parse(stored) as RuleAggregate[];

      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map(normalizeAggregate);
      }
    } catch {
      return [createDefaultAggregate()];
    }

    return [createDefaultAggregate()];
  }

  function saveRecords(): void {
    localStorage.setItem(storageKey, JSON.stringify(records));
  }

  function createDefaultAggregate(): RuleAggregate {
    const record = createBlankAggregate();
    return {
      ...record,
      rule: {
        ...record.rule,
        id: `demo-${options.endpoint}`,
        ruleCode: defaultRuleCode(),
        ruleName: defaultRuleName(),
        description: options.subtitle,
        cueSource: defaultCueSource(defaultRuleCode()),
      },
    };
  }

  function defaultRuleCode(): string {
    if (options.endpoint === 'rate-limits') {
      return 'rate-limit.checkout';
    }
    return `${options.endpoint.replace(/s$/, '')}.checkout`;
  }

  function defaultRuleName(): string {
    const names: Record<RulePageOptions['endpoint'], string> = {
      routes: 'Checkout route',
      breakers: 'Checkout breaker',
      'rate-limits': 'Checkout rate limit',
      auth: 'Checkout auth',
    };
    return names[options.endpoint];
  }

  function saveContext(): void {
    localStorage.setItem(instanceSpaceStorageKey, selectedInstanceSpaceId);
    localStorage.setItem(tenantStorageKey, selectedTenantId);
    localStorage.setItem(envStorageKey, selectedEnv);
    localStorage.setItem(clusterStorageKey, selectedCluster);
    localStorage.setItem(configGroupStorageKey, selectedConfigGroup);
  }

  function confirmRelease(record: RuleAggregate): Promise<boolean> {
    document.querySelector('[data-publish-confirm-modal]')?.remove();

    return new Promise((resolve) => {
      const modal = document.createElement('div');
      const close = (confirmed: boolean): void => {
        document.removeEventListener('keydown', handleKeydown);
        modal.remove();
        resolve(confirmed);
      };
      const handleKeydown = (event: KeyboardEvent): void => {
        if (event.key === 'Escape') {
          close(false);
        }
      };

      modal.className = 'publish-confirm-backdrop';
      modal.dataset.publishConfirmModal = 'true';
      modal.innerHTML = `
        <section class="publish-confirm-modal" role="dialog" aria-modal="true" aria-labelledby="governance-release-title">
          <div class="publish-confirm-header">
            <span class="publish-confirm-mark" aria-hidden="true"></span>
            <div>
              <p class="section-kicker">Release Confirmation</p>
              <h2 id="governance-release-title">发布治理规则</h2>
            </div>
          </div>
          <p class="publish-confirm-message">
            即将把 <strong>${escapeHtml(record.rule.ruleName)}</strong> 发布到
            <strong>${escapeHtml(selectedEnv)} / ${escapeHtml(selectedCluster)} / ${escapeHtml(selectedConfigGroup)}</strong>。
          </p>
          <dl class="publish-confirm-detail">
            <div>
              <dt>规则类型</dt>
              <dd>${escapeHtml(record.rule.ruleType)}</dd>
            </div>
            <div>
              <dt>规则编码</dt>
              <dd>${escapeHtml(record.rule.ruleCode)}</dd>
            </div>
            <div>
              <dt>实例空间</dt>
              <dd>${escapeHtml(selectedInstanceSpaceId)}</dd>
            </div>
          </dl>
          <div class="publish-confirm-actions">
            <button class="secondary-action" type="button" data-publish-confirm-action="cancel">取消</button>
            <button class="secondary-action publish-action publish-confirm-primary" type="button" data-publish-confirm-action="confirm">确认发布</button>
          </div>
        </section>
      `;

      document.body.appendChild(modal);
      document.addEventListener('keydown', handleKeydown);
      modal.addEventListener('click', (event) => {
        if (event.target === modal) {
          close(false);
        }
      });
      modal.querySelector<HTMLButtonElement>('[data-publish-confirm-action="cancel"]')?.addEventListener('click', () => close(false));
      modal.querySelector<HTMLButtonElement>('[data-publish-confirm-action="confirm"]')?.addEventListener('click', () => close(true));
      modal.querySelector<HTMLButtonElement>('[data-publish-confirm-action="confirm"]')?.focus();
    });
  }

  function readContextField(container: HTMLElement, field: string): string {
    return container.querySelector<HTMLInputElement | HTMLSelectElement>(`[data-governance-context-field="${field}"]`)?.value.trim() ?? '';
  }

  function readRuleField(container: HTMLElement, field: string): string {
    return container.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(`[data-rule-field="${field}"]`)?.value ?? '';
  }

  function readReleaseField(field: string): string {
    return document.querySelector<HTMLInputElement>(`[data-release-field="${field}"]`)?.value.trim() ?? '';
  }

  function readTextAreaValue(field: string): string {
    return document.querySelector<HTMLTextAreaElement>(`[data-rule-field="${field}"]`)?.value ?? '';
  }

  function readInputValue(field: string): string {
    return document.querySelector<HTMLInputElement>(`[data-rule-field="${field}"]`)?.value ?? '';
  }
}

function routeDetailSummary(detail: Record<string, unknown>): string {
  return `${String(detail.protocol ?? 'HTTP')} · ${String(detail.routeType ?? 'HTTP')}`;
}

function breakerDetailSummary(detail: Record<string, unknown>): string {
  return `${String(detail.breakerType ?? 'ERROR_RATE')} · ${String(detail.windowType ?? 'SLIDING')}`;
}

function rateLimitDetailSummary(detail: Record<string, unknown>): string {
  return `${String(detail.limitType ?? 'REQUEST')} · ${String(detail.limitAlgorithm ?? 'TOKEN_BUCKET')}`;
}

function authDetailSummary(detail: Record<string, unknown>): string {
  return `${String(detail.authPolicyType ?? 'JWT')} · ${String(detail.authAction ?? 'ALLOW')}`;
}

export const routeRuleOptions: RulePageOptions = {
  endpoint: 'routes',
  ruleType: 'ROUTE',
  title: '路由规则',
  subtitle: '管理服务入口、东西向调用、灰度、镜像、重写、重试和负载均衡策略。',
  tableTitle: '路由规则列表',
  detailSummary: routeDetailSummary,
  createDetail: () => ({
    routeType: 'HTTP',
    trafficDirection: 'INBOUND',
    protocol: 'HTTP',
    gateways: [],
    hosts: ['checkout.example.com'],
    sourceSelector: {},
    matchConditions: [],
    destinations: [],
    routeAction: {},
    rewritePolicy: {},
    redirectPolicy: {},
    mirrorPolicy: {},
    faultInjectionPolicy: {},
    timeoutPolicy: {},
    retryPolicy: {},
    loadBalancePolicy: {},
    localityPolicy: {},
  }),
};

export const breakerRuleOptions: RulePageOptions = {
  endpoint: 'breakers',
  ruleType: 'BREAKER',
  title: '熔断规则',
  subtitle: '按错误率、慢调用、连接池、异常记录、降级回退和半开恢复管理服务韧性。',
  tableTitle: '熔断规则列表',
  detailSummary: breakerDetailSummary,
  createDetail: () => ({
    breakerType: 'ERROR_RATE',
    protocol: 'HTTP',
    targetSelector: {},
    windowType: 'SLIDING',
    windowSize: 60,
    minimumCalls: 20,
    failureRateThreshold: 50,
    slowCallRateThreshold: 30,
    slowCallDurationMillis: 1000,
    openStateWaitMillis: 30000,
    permittedHalfOpenCalls: 5,
    connectionPoolPolicy: {},
    outlierDetectionPolicy: {},
    retryBudgetPolicy: {},
    exceptionRecordPolicy: {},
    exceptionIgnorePolicy: {},
    fallbackPolicy: {},
  }),
};

export const rateLimitRuleOptions: RulePageOptions = {
  endpoint: 'rate-limits',
  ruleType: 'RATE_LIMIT',
  title: '限流规则',
  subtitle: '管理服务级、接口级、租户级、来源级和模型调用级限流策略。',
  tableTitle: '限流规则列表',
  detailSummary: rateLimitDetailSummary,
  createDetail: () => ({
    limitType: 'REQUEST',
    limitAlgorithm: 'TOKEN_BUCKET',
    enforcementMode: 'BLOCK',
    targetSelector: {},
    dimensions: [],
    quotaConfig: { requests: 1000, unit: 'MINUTE' },
    windowConfig: {},
    burstConfig: {},
    modelLimitConfig: {},
    fallbackPolicy: {},
    responsePolicy: {},
  }),
};

export const authRuleOptions: RulePageOptions = {
  endpoint: 'auth',
  ruleType: 'AUTH',
  title: '鉴权规则',
  subtitle: '配置 mTLS、JWT、授权主体、授权资源、条件表达式和审计策略。',
  tableTitle: '鉴权规则列表',
  detailSummary: authDetailSummary,
  createDetail: () => ({
    authPolicyType: 'JWT',
    authAction: 'ALLOW',
    mtlsMode: 'STRICT',
    trustDomain: 'cluster.local',
    workloadSelector: {},
    peerSources: [],
    requestAuthentications: [],
    authorizationFrom: [],
    authorizationTo: [],
    authorizationWhen: [],
    jwtRules: [],
    extAuthzProvider: null,
    auditPolicy: {},
  }),
};

function isLocalRule(id: string): boolean {
  return id.startsWith('local-rule-') || id.startsWith('demo-');
}

function createLocalRuleId(): string {
  return `local-rule-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function getCurrentAppId(): string {
  return localStorage.getItem(appIdStorageKey)?.trim() || defaultAppId;
}

function getCurrentUserName(): string {
  return localStorage.getItem(userNameStorageKey)?.trim() || defaultUserName;
}

function createTimestamp(): string {
  return new Date().toLocaleString();
}

function defaultCueSource(ruleCode: string): string {
  return `package orbit\n\nrule: {\n  code: "${ruleCode || 'governance.rule'}"\n  enabled: true\n}\n`;
}

function normalizeRuleStatus(value: string): RuleStatus {
  return ['DRAFT', 'PUBLISHED', 'DISABLED', 'REVIEW'].includes(value) ? (value as RuleStatus) : 'DRAFT';
}

function stringifyJson(value: unknown): string {
  return JSON.stringify(value ?? {}, null, 2);
}

function parseJson(content: string, fallback: unknown): unknown {
  try {
    return JSON.parse(content);
  } catch {
    return fallback;
  }
}

function isValidJson(content: string): boolean {
  try {
    JSON.parse(content);
    return true;
  } catch {
    return false;
  }
}

function extractResponseError(text: string, status: number): string {
  if (!text.trim()) {
    return `HTTP ${status}`;
  }

  try {
    const parsed = JSON.parse(text) as { message?: string; error?: string; detail?: string };
    return parsed.message ?? parsed.error ?? parsed.detail ?? `HTTP ${status}`;
  } catch {
    return text.slice(0, 180);
  }
}
