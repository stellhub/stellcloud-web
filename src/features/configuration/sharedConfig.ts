import { findBackend } from '../../app/backendDirectory';
import { normalizeError, requestBackend } from '../../app/httpClient';
import { escapeAttribute, escapeHtml } from '../../shared/html';
import type { HttpMethod, MetricTone, ModulePage, ModulePageDefinition } from '../../shared/types';

type ConfigFormat = 'txt' | 'yaml' | 'properties' | 'toml' | 'json';
type ConfigEnvironment = 'dev' | 'uat' | 'pre' | 'prod';
type ConfigStatus = 'draft' | 'published';
type RemoteState = 'idle' | 'loading' | 'ready' | 'error';

interface CommonConfigRecord {
  id: string;
  ownerId: string;
  name: string;
  description: string;
  environment: string;
  cluster: string;
  group: string;
  format: ConfigFormat;
  formatLocked: boolean;
  content: string;
  version: string;
  status: ConfigStatus;
  updatedBy: string;
  updatedAt: string;
  publishedAt?: string;
}

interface CommonConfigListResponse {
  records: CommonConfigRecord[];
}

interface CommonConfigScopeResponse {
  environments: string[];
  clustersByEnvironment: Record<string, string[]>;
  groups: string[];
}

interface ValidationIssue {
  line: number;
  message: string;
}

interface ValidationResult {
  ok: boolean;
  message: string;
  issues: ValidationIssue[];
}

interface FormatResult {
  ok: boolean;
  content: string;
  issues: ValidationIssue[];
}

const storageKey = 'stellcloud.shared-config.records.v1';
const ownerStorageKey = 'stellcloud.shared-config.owner.v1';
const environmentStorageKey = 'stellcloud.shared-config.environment.v1';
const clusterStorageKey = 'stellcloud.shared-config.cluster.v1';
const groupStorageKey = 'stellcloud.shared-config.group.v1';
const userNameStorageKey = 'stellcloud.current-user-name.v1';
const defaultOwnerId = 'global';
const defaultUserName = 'xiaoy';

const environmentOptions: ConfigEnvironment[] = ['dev', 'uat', 'pre', 'prod'];
const formatOptions: Array<{ value: ConfigFormat; label: string }> = [
  { value: 'txt', label: 'TXT' },
  { value: 'yaml', label: 'YAML' },
  { value: 'properties', label: 'Properties' },
  { value: 'toml', label: 'TOML' },
  { value: 'json', label: 'JSON' },
];

const definition: ModulePageDefinition = {
  title: '通用配置',
  subtitle: '跨应用共享配置的统一管理入口。',
  metrics: [],
  tableTitle: '通用配置列表',
  table: { columns: [], rows: [] },
  actions: ['新建配置', '保存草稿', '发布配置', '删除配置'],
};

let records = loadRecords();
let scopeOptions = createScopeOptions(records);
let selectedOwnerId = localStorage.getItem(ownerStorageKey)?.trim() || defaultOwnerId;
let selectedEnvironment = loadEnvironmentValue(environmentStorageKey, records[0]?.environment ?? 'prod');
let selectedCluster = loadScopeValue(clusterStorageKey, findClustersForEnvironment(selectedEnvironment, 'default')[0] ?? 'default');
let selectedGroup = loadScopeValue(groupStorageKey, findGroups('platform')[0] ?? 'platform');
let selectedRecordId = readSelectedIdFromLocation() ?? findScopedRecords()[0]?.id ?? records[0]?.id ?? '';
let validationResult: ValidationResult = createValidationResult(true, '当前公共配置格式有效。');
let remoteState: RemoteState = 'idle';
let remoteError = '';

const sharedConfigPage: ModulePage = {
  definition,
  renderContext() {
    return `<section class="config-context-layout shared-config-context" data-shared-config-context>${renderOwnerPanel()}${renderScopePanel()}</section>`;
  },
  render() {
    return `<section class="app-config-workbench shared-config-workbench" data-shared-config-workbench></section>`;
  },
  mount(container) {
    renderContext(container);
    renderWorkbench(container);
    void refreshRemoteRecords(container);
  },
};

export default sharedConfigPage;

function renderContext(container: HTMLElement): void {
  const target = container.querySelector<HTMLElement>('[data-shared-config-context]');

  if (!target) {
    return;
  }

  target.innerHTML = `${renderOwnerPanel()}${renderScopePanel()}`;
  bindContextEvents(container);
}

function renderWorkbench(container: HTMLElement): void {
  const target = container.querySelector<HTMLElement>('[data-shared-config-workbench]');

  if (!target) {
    return;
  }

  syncStateFromLocation();
  const selectedRecord = getSelectedRecord();
  validationResult = validateRecord(selectedRecord);
  target.innerHTML = `
    ${renderRemoteState()}
    ${renderMetrics()}
    <section class="config-workspace">
      <aside class="panel config-list-panel">
        <div class="section-heading">
          <div>
            <p class="section-kicker">Shared Config</p>
            <h2>公共配置入口</h2>
          </div>
          <button class="secondary-action compact-action" data-shared-action="create">新建配置</button>
        </div>
        <div class="config-list">
          ${
            findScopedRecords().length > 0
              ? findScopedRecords().map((record) => renderListItem(record, record.id === selectedRecord.id)).join('')
              : '<div class="empty-state">当前范围暂无公共配置。</div>'
          }
        </div>
      </aside>

      <section class="panel config-editor-panel">
        <div class="section-heading">
          <div>
            <p class="section-kicker">Shared Scope</p>
            <h2>公共配置编辑</h2>
          </div>
          <span class="config-status ${selectedRecord.status}">${renderStatusLabel(selectedRecord.status)}</span>
        </div>

        <form class="config-form" data-shared-form>
          <input type="hidden" data-shared-field="id" value="${escapeAttribute(selectedRecord.id)}" />
          <input type="hidden" data-shared-field="version" value="${escapeAttribute(selectedRecord.version)}" />
          <input type="hidden" data-shared-field="status" value="${escapeAttribute(selectedRecord.status)}" />

          <div class="config-field-grid">
            <label class="config-field">
              <span>配置名称</span>
              <input data-shared-field="name" value="${escapeAttribute(selectedRecord.name)}" placeholder="gateway.yaml" />
            </label>
            <label class="config-field">
              <span>格式</span>
              <select data-shared-field="format" ${selectedRecord.formatLocked ? 'disabled' : ''}>
                ${formatOptions
                  .map(
                    (format) => `
                      <option value="${format.value}" ${selectedRecord.format === format.value ? 'selected' : ''}>
                        ${format.label}
                      </option>
                    `,
                  )
                  .join('')}
              </select>
              ${selectedRecord.formatLocked ? '<em>已发布公共配置的文件格式不可修改</em>' : ''}
            </label>
          </div>

          <label class="config-field">
            <span>配置描述</span>
            <input data-shared-field="description" value="${escapeAttribute(selectedRecord.description)}" placeholder="描述共享配置用途、消费者和回滚方式" />
          </label>

          <label class="config-field config-editor-field">
            <span>配置内容</span>
            <textarea data-shared-field="content" spellcheck="false">${escapeHtml(selectedRecord.content)}</textarea>
          </label>
        </form>

        <div class="editor-actions">
          <button class="secondary-action" data-shared-action="validate">校验</button>
          <button class="secondary-action" data-shared-action="format">格式化</button>
          <button class="secondary-action" data-shared-action="save">保存草稿</button>
          <button class="secondary-action publish-action" data-shared-action="publish">发布</button>
          <button class="secondary-action danger-action" data-shared-action="delete">删除</button>
        </div>

        <div class="config-meta">
          <span>版本 ${escapeHtml(selectedRecord.version)}</span>
          <span>更新人 ${escapeHtml(selectedRecord.updatedBy)}</span>
          <span>更新时间 ${escapeHtml(selectedRecord.updatedAt)}</span>
          ${selectedRecord.publishedAt ? `<span>发布时间 ${escapeHtml(selectedRecord.publishedAt)}</span>` : ''}
        </div>

        <div data-shared-validation-result>${renderValidationResult(validationResult)}</div>
      </section>
    </section>
  `;
  bindWorkbenchEvents(container);
}

function bindContextEvents(container: HTMLElement): void {
  container.querySelector<HTMLInputElement>('[data-shared-scope-field="ownerId"]')?.addEventListener('change', (event) => {
    selectedOwnerId = (event.currentTarget as HTMLInputElement).value.trim() || defaultOwnerId;
    handleScopeChanged(container);
  });

  container.querySelector<HTMLSelectElement>('[data-shared-scope-field="environment"]')?.addEventListener('change', (event) => {
    selectedEnvironment = normalizeEnvironment((event.currentTarget as HTMLSelectElement).value);
    selectedCluster = findClustersForEnvironment(selectedEnvironment, 'default')[0] ?? 'default';
    handleScopeChanged(container);
  });

  container.querySelector<HTMLSelectElement>('[data-shared-scope-field="cluster"]')?.addEventListener('change', (event) => {
    selectedCluster = (event.currentTarget as HTMLSelectElement).value;
    handleScopeChanged(container);
  });

  container.querySelector<HTMLSelectElement>('[data-shared-scope-field="group"]')?.addEventListener('change', (event) => {
    selectedGroup = normalizeGroupName((event.currentTarget as HTMLSelectElement).value);
    handleScopeChanged(container);
  });
}

function bindWorkbenchEvents(container: HTMLElement): void {
  container.querySelectorAll<HTMLElement>('[data-shared-select]').forEach((item) => {
    item.addEventListener('click', () => {
      selectedRecordId = item.dataset.sharedSelect ?? selectedRecordId;
      syncSelectedRecordInLocation(selectedRecordId);
      renderWorkbench(container);
    });
  });

  container.querySelector<HTMLButtonElement>('[data-shared-action="create"]')?.addEventListener('click', () => {
    const record = createBlankRecord(undefined, selectedEnvironment, selectedCluster, selectedGroup);
    records = [record, ...records];
    selectedRecordId = record.id;
    saveRecords();
    syncSelectedRecordInLocation(record.id);
    renderContext(container);
    renderWorkbench(container);
  });

  container.querySelector<HTMLButtonElement>('[data-shared-action="validate"]')?.addEventListener('click', () => {
    const draft = readRecordFromForm(container);
    validationResult = validateRecord(draft);
    renderValidation(container, validationResult);
  });

  container.querySelector<HTMLButtonElement>('[data-shared-action="format"]')?.addEventListener('click', () => {
    const draft = readRecordFromForm(container);
    const result = formatContent(draft.format, draft.content);

    if (result.ok) {
      const editor = container.querySelector<HTMLTextAreaElement>('[data-shared-field="content"]');

      if (editor) {
        editor.value = result.content;
      }

      validationResult = validateRecord({ ...draft, content: result.content });
    } else {
      validationResult = createValidationResult(false, '格式化失败，请先修正公共配置内容。', result.issues);
    }

    renderValidation(container, validationResult);
  });

  container.querySelector<HTMLButtonElement>('[data-shared-action="save"]')?.addEventListener('click', () => {
    void saveDraft(container);
  });

  container.querySelector<HTMLButtonElement>('[data-shared-action="publish"]')?.addEventListener('click', () => {
    void publishDraft(container);
  });

  container.querySelector<HTMLButtonElement>('[data-shared-action="delete"]')?.addEventListener('click', () => {
    void deleteDraft(container);
  });

  container.querySelector<HTMLSelectElement>('[data-shared-field="format"]')?.addEventListener('change', () => {
    const draft = readRecordFromForm(container);
    validationResult = validateRecord(draft);
    renderValidation(container, validationResult);
  });
}

function handleScopeChanged(container: HTMLElement): void {
  selectedGroup = normalizeGroupName(selectedGroup);
  saveScope();
  selectedRecordId = findScopedRecords()[0]?.id ?? '';
  syncSelectedRecordInLocation(selectedRecordId);
  renderContext(container);
  renderWorkbench(container);
  void refreshRemoteRecords(container);
}

async function refreshRemoteRecords(container: HTMLElement): Promise<void> {
  remoteState = 'loading';
  remoteError = '';
  renderWorkbench(container);

  try {
    const [scopeResponse, listResponse] = await Promise.all([
      requestSharedConfigApi<CommonConfigScopeResponse>(`/common-config/scope?ownerId=${encodeURIComponent(selectedOwnerId)}`),
      requestSharedConfigApi<CommonConfigListResponse>(`/common-config?${buildScopeQuery().toString()}`),
    ]);
    applyScopeResponse(scopeResponse);
    records = mergeScopedRecords(records, listResponse.records.map(normalizeRecord));
    selectedRecordId = readSelectedIdFromLocation() ?? findScopedRecords()[0]?.id ?? records[0]?.id ?? '';
    remoteState = 'ready';
    saveRecords();
  } catch (error) {
    remoteState = 'error';
    remoteError = `加载公共配置失败，当前展示本地缓存：${normalizeError(error)}`;
  }

  renderContext(container);
  renderWorkbench(container);
}

async function saveDraft(container: HTMLElement): Promise<void> {
  const draft = readRecordFromForm(container);
  const result = validateRecord(draft);

  if (!result.ok) {
    validationResult = result;
    renderValidation(container, result);
    return;
  }

  try {
    const method: HttpMethod = isLocalRecord(draft) ? 'POST' : 'PUT';
    const path = method === 'POST' ? '/common-config' : `/common-config/${encodeURIComponent(draft.id)}`;
    const saved = await requestSharedConfigApi<CommonConfigRecord>(path, method, toRemotePayload({ ...draft, status: 'draft' }));
    upsertRecord(normalizeRecord(saved));
    remoteState = 'ready';
    remoteError = '';
  } catch (error) {
    remoteState = 'error';
    remoteError = `保存公共配置失败，未写入 stellcloud-control-plane：${normalizeError(error)}`;
    renderContext(container);
    renderWorkbench(container);
    return;
  }

  renderContext(container);
  renderWorkbench(container);
}

async function publishDraft(container: HTMLElement): Promise<void> {
  const draft = readRecordFromForm(container);
  const result = validateRecord(draft);

  if (!result.ok) {
    validationResult = result;
    renderValidation(container, result);
    return;
  }

  const confirmed = await confirmSharedPublish(draft);

  if (!confirmed) {
    return;
  }

  try {
    const published = await requestSharedConfigApi<CommonConfigRecord>(
      `/common-config/${encodeURIComponent(draft.id)}/publish`,
      'POST',
      toRemotePayload(draft),
    );
    upsertRecord(normalizeRecord(published));
    remoteState = 'ready';
    remoteError = '';
  } catch (error) {
    remoteState = 'error';
    remoteError = `发布公共配置失败，未写入 stellcloud-control-plane：${normalizeError(error)}`;
    renderContext(container);
    renderWorkbench(container);
    return;
  }

  renderContext(container);
  renderWorkbench(container);
}

function confirmSharedPublish(record: CommonConfigRecord): Promise<boolean> {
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
      <section class="publish-confirm-modal" role="dialog" aria-modal="true" aria-labelledby="shared-publish-confirm-title">
        <div class="publish-confirm-header">
          <span class="publish-confirm-mark" aria-hidden="true"></span>
          <div>
            <p class="section-kicker">Release Confirmation</p>
            <h2 id="shared-publish-confirm-title">发布公共配置</h2>
          </div>
        </div>
        <p class="publish-confirm-message">
          即将把 <strong>${escapeHtml(record.name || record.id)}</strong> 发布到
          <strong>${escapeHtml(record.ownerId)} / ${escapeHtml(record.environment)} / ${escapeHtml(record.cluster)} / ${escapeHtml(record.group)}</strong>。
        </p>
        <dl class="publish-confirm-detail">
          <div>
            <dt>格式</dt>
            <dd>${renderFormatLabel(record.format)}</dd>
          </div>
          <div>
            <dt>版本</dt>
            <dd>${escapeHtml(record.version)}</dd>
          </div>
          <div>
            <dt>状态</dt>
            <dd>${renderStatusLabel(record.status)}</dd>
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

async function deleteDraft(container: HTMLElement): Promise<void> {
  const draft = readRecordFromForm(container);
  const confirmed = window.confirm(`确认删除公共配置 ${draft.name || draft.id}？`);

  if (!confirmed) {
    return;
  }

  try {
    const params = new URLSearchParams({
      ownerId: selectedOwnerId,
      environment: selectedEnvironment,
      cluster: selectedCluster,
    });
    await requestSharedConfigApi<void>(`/common-config/${encodeURIComponent(draft.id)}?${params.toString()}`, 'DELETE');
    remoteState = 'ready';
    remoteError = '';
  } catch (error) {
    remoteState = 'error';
    remoteError = `删除公共配置失败，未写入 stellcloud-control-plane：${normalizeError(error)}`;
    renderContext(container);
    renderWorkbench(container);
    return;
  }

  records = records.filter((record) => record.id !== draft.id);
  selectedRecordId = findScopedRecords()[0]?.id ?? '';
  saveRecords();
  syncSelectedRecordInLocation(selectedRecordId);
  renderContext(container);
  renderWorkbench(container);
}

function renderOwnerPanel(): string {
  return `
    <section class="app-scope-panel" aria-label="Shared config owner">
      <div>
        <p class="section-kicker">公共配置 Owner</p>
        <label class="config-field scope-field">
          <span>ownerId</span>
          <input data-shared-scope-field="ownerId" value="${escapeAttribute(selectedOwnerId)}" placeholder="global" />
        </label>
      </div>
    </section>
  `;
}

function renderScopePanel(): string {
  const clusters = findClustersForEnvironment(selectedEnvironment, '');
  const groups = findGroups(selectedGroup);

  return `
    <section class="panel config-scope-panel shared-config-scope-panel">
      <div>
        <p class="section-kicker">Scope</p>
        <h2>配置范围</h2>
      </div>
      <label class="config-field scope-field">
        <span>环境</span>
        <select data-shared-scope-field="environment">
          ${environmentOptions
            .map(
              (environment) => `
                <option value="${escapeAttribute(environment)}" ${environment === selectedEnvironment ? 'selected' : ''}>
                  ${escapeHtml(environment)}
                </option>
              `,
            )
            .join('')}
        </select>
      </label>
      <label class="config-field scope-field">
        <span>集群</span>
        <select data-shared-scope-field="cluster">
          ${clusters
            .map(
              (cluster) => `
                <option value="${escapeAttribute(cluster)}" ${cluster === selectedCluster ? 'selected' : ''}>
                  ${escapeHtml(cluster)}
                </option>
              `,
            )
            .join('')}
        </select>
      </label>
      <label class="config-field scope-field">
        <span>配置组</span>
        <select data-shared-scope-field="group">
          ${groups
            .map(
              (group) => `
                <option value="${escapeAttribute(group)}" ${group === selectedGroup ? 'selected' : ''}>
                  ${escapeHtml(group)}
                </option>
              `,
            )
            .join('')}
        </select>
      </label>
    </section>
  `;
}

function renderRemoteState(): string {
  if (remoteState === 'loading') {
    return `<section class="config-remote-panel is-loading"><span>正在同步公共配置数据...</span></section>`;
  }

  if (remoteState === 'error') {
    return `<section class="config-remote-panel is-error"><span>${escapeHtml(remoteError)}</span></section>`;
  }

  return '';
}

function renderMetrics(): string {
  const scopedRecords = findScopedRecords();
  const metrics: Array<{ label: string; value: string; tone: MetricTone }> = [
    { label: '公共配置', value: String(scopedRecords.length), tone: 'blue' },
    { label: '已发布', value: String(scopedRecords.filter((record) => record.status === 'published').length), tone: 'green' },
    { label: '草稿', value: String(scopedRecords.filter((record) => record.status === 'draft').length), tone: 'orange' },
    { label: '当前组', value: selectedGroup, tone: 'red' },
  ];

  return `
    <section class="metric-grid" aria-label="Shared config metrics">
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

function renderListItem(record: CommonConfigRecord, active: boolean): string {
  return `
    <button class="config-list-item ${active ? 'is-active' : ''}" data-shared-select="${escapeAttribute(record.id)}" type="button">
      <div>
        <strong>${escapeHtml(record.name)}</strong>
        <span>${renderFormatLabel(record.format)} · ${escapeHtml(record.version)} · ${escapeHtml(record.group)}</span>
      </div>
      <div class="config-list-footer">
        <span class="config-status ${record.status}">${renderStatusLabel(record.status)}</span>
      </div>
    </button>
  `;
}

function renderValidation(container: HTMLElement, result: ValidationResult): void {
  const target = container.querySelector<HTMLElement>('[data-shared-validation-result]');

  if (target) {
    target.innerHTML = renderValidationResult(result);
  }
}

function renderValidationResult(result: ValidationResult): string {
  return `
    <section class="validation-panel ${result.ok ? 'is-valid' : 'is-invalid'}">
      <div>
        <p class="section-kicker">Format Check</p>
        <h3>${escapeHtml(result.message)}</h3>
      </div>
      ${
        result.issues.length === 0
          ? '<p>前端校验已完成，当前公共配置可以保存或发布。</p>'
          : `<ul>${result.issues.map((issue) => `<li>第 ${issue.line} 行：${escapeHtml(issue.message)}</li>`).join('')}</ul>`
      }
    </section>
  `;
}

async function requestSharedConfigApi<T>(path: string, method: HttpMethod = 'GET', body?: unknown): Promise<T> {
  const response = await requestBackend(
    findBackend('stellnula'),
    method,
    path,
    body === undefined ? undefined : JSON.stringify(body),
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

function toRemotePayload(record: CommonConfigRecord): Record<string, string> {
  return {
    id: record.id,
    ownerId: selectedOwnerId,
    name: record.name,
    description: record.description,
    environment: record.environment || selectedEnvironment,
    cluster: record.cluster || selectedCluster,
    group: record.group || selectedGroup,
    format: record.format,
    content: record.content,
    updatedBy: getCurrentUserName(),
  };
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

function readRecordFromForm(container: HTMLElement): CommonConfigRecord {
  const id = readField(container, 'id');
  const current = records.find((record) => record.id === id) ?? createBlankRecord(id);
  const status = readField(container, 'status') === 'published' ? 'published' : 'draft';
  const format = current.formatLocked ? current.format : normalizeFormat(readField(container, 'format'));

  return {
    ...current,
    id,
    ownerId: selectedOwnerId,
    name: readField(container, 'name').trim(),
    description: readField(container, 'description').trim(),
    environment: selectedEnvironment,
    cluster: selectedCluster,
    group: selectedGroup,
    format,
    formatLocked: current.formatLocked,
    content: readField(container, 'content'),
    version: readField(container, 'version') || current.version,
    status,
  };
}

function readField(container: HTMLElement, field: string): string {
  const target = container.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
    `[data-shared-field="${field}"]`,
  );

  return target?.value ?? '';
}

function validateRecord(record: CommonConfigRecord): ValidationResult {
  const issues: ValidationIssue[] = [];

  if (!record.name) {
    issues.push({ line: 1, message: '配置名称不能为空。' });
  }

  if (!record.ownerId) {
    issues.push({ line: 1, message: 'ownerId 不能为空。' });
  }

  if (!isSupportedEnvironment(record.environment)) {
    issues.push({ line: 1, message: '环境仅支持 dev、uat、pre、prod。' });
  }

  if (!record.cluster) {
    issues.push({ line: 1, message: '集群不能为空。' });
  }

  if (!record.group) {
    issues.push({ line: 1, message: '配置组不能为空。' });
  }

  if (!record.content.trim()) {
    issues.push({ line: 1, message: '配置内容不能为空。' });
  }

  issues.push(...validateContent(record.format, record.content));

  if (issues.length > 0) {
    return createValidationResult(false, `${renderFormatLabel(record.format)} 校验未通过。`, issues);
  }

  return createValidationResult(true, `${renderFormatLabel(record.format)} 校验通过。`);
}

function validateContent(format: ConfigFormat, content: string): ValidationIssue[] {
  if (format === 'json') {
    return validateJson(content);
  }

  if (format === 'yaml') {
    return validateYaml(content);
  }

  if (format === 'properties') {
    return validateProperties(content);
  }

  if (format === 'toml') {
    return validateToml(content);
  }

  return [];
}

function validateJson(content: string): ValidationIssue[] {
  try {
    JSON.parse(content);
    return [];
  } catch (error) {
    return [{ line: extractJsonErrorLine(content, error), message: error instanceof Error ? error.message : 'JSON 解析失败。' }];
  }
}

function validateYaml(content: string): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  splitLines(content).forEach((rawLine, index) => {
    const line = rawLine.trim();

    if (!line || line.startsWith('#') || /^\s*-\s+/.test(rawLine)) {
      return;
    }

    if (rawLine.includes('\t')) {
      issues.push({ line: index + 1, message: 'YAML 缩进不能使用 tab，请使用空格。' });
    }

    if (!/^[A-Za-z0-9_.-][A-Za-z0-9_.-]*\s*:($|\s+.+)/.test(line)) {
      issues.push({ line: index + 1, message: 'YAML 行需要使用 key: value 或列表项格式。' });
    }
  });

  return [...issues, ...validateBalancedPairs(content, 'YAML')];
}

function validateProperties(content: string): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  splitLines(content).forEach((rawLine, index) => {
    const line = rawLine.trim();

    if (!line || line.startsWith('#') || line.startsWith('!')) {
      return;
    }

    if (!/^([^:=\s][^:=]*?)\s*[:=]\s*(.*)$/.test(line)) {
      issues.push({ line: index + 1, message: 'Properties 行需要使用 key=value 或 key: value 格式。' });
    }
  });

  return issues;
}

function validateToml(content: string): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  splitLines(content).forEach((rawLine, index) => {
    const line = rawLine.trim();

    if (!line || line.startsWith('#') || /^\[[A-Za-z0-9_.-]+]$/.test(line)) {
      return;
    }

    const assignment = line.match(/^([A-Za-z0-9_.-]+)\s*=\s*(.+)$/);

    if (!assignment) {
      issues.push({ line: index + 1, message: 'TOML 行需要使用 [section] 或 key = value 格式。' });
      return;
    }

    if (!isValidTomlValue(assignment[2])) {
      issues.push({ line: index + 1, message: 'TOML value 需要是字符串、数字、布尔值、数组或内联对象。' });
    }
  });

  return [...issues, ...validateBalancedPairs(content, 'TOML')];
}

function formatContent(format: ConfigFormat, content: string): FormatResult {
  const issues = validateContent(format, content);

  if (issues.length > 0) {
    return { ok: false, content, issues };
  }

  if (format === 'json') {
    return { ok: true, content: `${JSON.stringify(JSON.parse(content), null, 2)}\n`, issues: [] };
  }

  if (format === 'properties') {
    return { ok: true, content: formatProperties(content), issues: [] };
  }

  if (format === 'toml') {
    return { ok: true, content: formatToml(content), issues: [] };
  }

  return { ok: true, content: normalizePlainText(content), issues: [] };
}

function formatProperties(content: string): string {
  return `${splitLines(content)
    .map((rawLine) => {
      const line = rawLine.trim();

      if (!line || line.startsWith('#') || line.startsWith('!')) {
        return line;
      }

      const separator = line.includes('=') ? '=' : ':';
      const [key, ...value] = line.split(separator);
      return `${key.trim()}=${value.join(separator).trim()}`;
    })
    .join('\n')}\n`;
}

function formatToml(content: string): string {
  return `${splitLines(content)
    .map((rawLine) => {
      const line = rawLine.trim();

      if (!line || line.startsWith('#') || line.startsWith('[')) {
        return line;
      }

      const [key, ...value] = line.split('=');
      return `${key.trim()} = ${value.join('=').trim()}`;
    })
    .join('\n')}\n`;
}

function normalizePlainText(content: string): string {
  return `${splitLines(content)
    .map((line) => line.replace(/\s+$/g, ''))
    .join('\n')}\n`;
}

function isValidTomlValue(value: string): boolean {
  const normalized = value.trim();

  return (
    /^".*"$/.test(normalized) ||
    /^'.*'$/.test(normalized) ||
    /^(true|false)$/.test(normalized) ||
    /^-?\d+(\.\d+)?$/.test(normalized) ||
    /^\[.*]$/.test(normalized) ||
    /^{.*}$/.test(normalized)
  );
}

function validateBalancedPairs(content: string, label: string): ValidationIssue[] {
  const pairs: Array<[string, string]> = [
    ['{', '}'],
    ['[', ']'],
    ['(', ')'],
  ];
  const issues: ValidationIssue[] = [];

  pairs.forEach(([open, close]) => {
    if (countCharacters(content, open) !== countCharacters(content, close)) {
      issues.push({ line: 1, message: `${label} 中 ${open}${close} 数量不匹配。` });
    }
  });

  return issues;
}

function countCharacters(content: string, char: string): number {
  return [...content].filter((item) => item === char).length;
}

function splitLines(content: string): string[] {
  return content.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
}

function extractJsonErrorLine(content: string, error: unknown): number {
  if (!(error instanceof Error)) {
    return 1;
  }

  const positionMatch = error.message.match(/position\s+(\d+)/i);

  if (!positionMatch) {
    return 1;
  }

  return splitLines(content.slice(0, Number(positionMatch[1]))).length;
}

function upsertRecord(record: CommonConfigRecord): void {
  const index = records.findIndex((item) => item.id === record.id);

  if (index >= 0) {
    records = records.map((item) => (item.id === record.id ? record : item));
  } else {
    records = [record, ...records];
  }

  selectedRecordId = record.id;
  saveRecords();
  syncSelectedRecordInLocation(record.id);
}

function syncStateFromLocation(): void {
  const recordId = readSelectedIdFromLocation();
  const record = recordId ? records.find((item) => item.id === recordId) : undefined;

  if (record) {
    selectedOwnerId = record.ownerId || selectedOwnerId;
    selectedEnvironment = normalizeEnvironment(record.environment);
    selectedCluster = record.cluster;
    selectedGroup = normalizeGroupName(record.group);
    saveScope();
  }
}

function syncSelectedRecordInLocation(recordId: string): void {
  const params = new URLSearchParams(window.location.search);

  if (recordId) {
    params.set('configId', recordId);
  } else {
    params.delete('configId');
  }

  const nextUrl = `${window.location.pathname}?${params.toString()}`;

  if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
    window.history.replaceState({}, '', nextUrl);
  }
}

function readSelectedIdFromLocation(): string | undefined {
  return new URLSearchParams(window.location.search).get('configId') ?? undefined;
}

function findScopedRecords(): CommonConfigRecord[] {
  return records.filter(
    (record) =>
      record.ownerId === selectedOwnerId &&
      record.environment === selectedEnvironment &&
      record.cluster === selectedCluster &&
      normalizeGroupName(record.group) === selectedGroup,
  );
}

function findClustersForEnvironment(environment: string, fallback = selectedCluster || 'default'): string[] {
  const normalizedEnvironment = normalizeEnvironment(environment);
  const scopedClusters = scopeOptions.clustersByEnvironment[normalizedEnvironment] ?? [];
  const recordClusters = records.filter((record) => record.environment === normalizedEnvironment).map((record) => record.cluster);
  return uniqueValues([...scopedClusters, ...recordClusters], fallback);
}

function findGroups(fallback = selectedGroup || 'platform'): string[] {
  return uniqueValues([...scopeOptions.groups, ...records.map((record) => record.group)], fallback);
}

function uniqueValues(values: string[], fallback: string): string[] {
  const normalized = values.map((value) => value.trim()).filter(Boolean);
  const unique = Array.from(new Set(normalized));

  if (fallback && !unique.includes(fallback)) {
    unique.push(fallback);
  }

  return unique.length > 0 ? unique : ['default'];
}

function loadScopeValue(key: string, fallback: string): string {
  return localStorage.getItem(key)?.trim() || fallback;
}

function loadEnvironmentValue(key: string, fallback: string): ConfigEnvironment {
  return normalizeEnvironment(localStorage.getItem(key) ?? fallback);
}

function saveScope(): void {
  localStorage.setItem(ownerStorageKey, selectedOwnerId);
  localStorage.setItem(environmentStorageKey, selectedEnvironment);
  localStorage.setItem(clusterStorageKey, selectedCluster);
  localStorage.setItem(groupStorageKey, selectedGroup);
}

function getSelectedRecord(): CommonConfigRecord {
  const selected = findScopedRecords().find((record) => record.id === selectedRecordId);

  if (selected) {
    return selected;
  }

  const firstScopedRecord = findScopedRecords()[0];

  if (firstScopedRecord) {
    selectedRecordId = firstScopedRecord.id;
    syncSelectedRecordInLocation(firstScopedRecord.id);
    return firstScopedRecord;
  }

  const record = createBlankRecord(undefined, selectedEnvironment, selectedCluster, selectedGroup);
  records = [record, ...records];
  selectedRecordId = record.id;
  saveRecords();
  syncSelectedRecordInLocation(record.id);
  return record;
}

function loadRecords(): CommonConfigRecord[] {
  const stored = localStorage.getItem(storageKey);

  if (!stored) {
    return createDefaultRecords();
  }

  try {
    const parsed = JSON.parse(stored) as CommonConfigRecord[];

    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed.map(normalizeRecord);
    }
  } catch {
    return createDefaultRecords();
  }

  return createDefaultRecords();
}

function saveRecords(): void {
  localStorage.setItem(storageKey, JSON.stringify(records));
}

function normalizeRecord(record: CommonConfigRecord): CommonConfigRecord {
  const environment = normalizeEnvironment(record.environment);
  const group = normalizeGroupName(record.group || 'platform');

  return {
    ...createBlankRecord(record.id, environment, record.cluster, group),
    ...record,
    ownerId: record.ownerId || selectedOwnerId,
    environment,
    group,
    format: normalizeFormat(record.format),
    formatLocked: Boolean(record.formatLocked || record.status === 'published'),
    status: record.status === 'published' ? 'published' : 'draft',
  };
}

function createDefaultRecords(): CommonConfigRecord[] {
  const now = createTimestamp();

  return [
    {
      id: 'common-config-platform-gateway',
      ownerId: defaultOwnerId,
      name: 'gateway.yaml',
      description: '平台网关默认配置。',
      environment: 'prod',
      cluster: 'default',
      group: 'platform',
      format: 'yaml',
      formatLocked: false,
      content: 'gateway:\n  enabled: true\n  timeoutMs: 1200\n',
      version: 'v1',
      status: 'draft',
      updatedBy: defaultUserName,
      updatedAt: now,
    },
  ];
}

function createBlankRecord(
  id = createRecordId(),
  environment = 'dev',
  cluster = 'default',
  group = 'platform',
): CommonConfigRecord {
  return {
    id,
    ownerId: selectedOwnerId,
    name: 'shared-config.yaml',
    description: '',
    environment,
    cluster,
    group: normalizeGroupName(group),
    format: 'yaml',
    formatLocked: false,
    content: 'shared:\n  enabled: true\n',
    version: 'v1',
    status: 'draft',
    updatedBy: getCurrentUserName(),
    updatedAt: createTimestamp(),
  };
}

function buildScopeQuery(): URLSearchParams {
  return new URLSearchParams({
    ownerId: selectedOwnerId,
    environment: selectedEnvironment,
    cluster: selectedCluster,
    group: selectedGroup,
  });
}

function applyScopeResponse(response: CommonConfigScopeResponse): void {
  scopeOptions = {
    environments: response.environments?.map(normalizeEnvironment) ?? environmentOptions,
    clustersByEnvironment: normalizeClustersByEnvironment(response.clustersByEnvironment ?? {}),
    groups: response.groups?.map(normalizeGroupName).filter(Boolean) ?? ['platform'],
  };

  if (!findClustersForEnvironment(selectedEnvironment).includes(selectedCluster)) {
    selectedCluster = findClustersForEnvironment(selectedEnvironment, 'default')[0] ?? 'default';
  }

  saveScope();
}

function createScopeOptions(configRecords: CommonConfigRecord[]): CommonConfigScopeResponse {
  const clustersByEnvironment = environmentOptions.reduce<Record<string, string[]>>((result, environment) => {
    result[environment] = uniqueValues(
      configRecords.filter((record) => normalizeEnvironment(record.environment) === environment).map((record) => record.cluster),
      'default',
    );
    return result;
  }, {});

  return {
    environments: environmentOptions,
    clustersByEnvironment,
    groups: uniqueValues(configRecords.map((record) => record.group), 'platform'),
  };
}

function normalizeClustersByEnvironment(value: Record<string, string[]>): Record<string, string[]> {
  return Object.entries(value).reduce<Record<string, string[]>>((result, [environment, clusters]) => {
    result[normalizeEnvironment(environment)] = uniqueValues(clusters, 'default');
    return result;
  }, {});
}

function mergeScopedRecords(current: CommonConfigRecord[], scopedRecords: CommonConfigRecord[]): CommonConfigRecord[] {
  const outsideScope = current.filter(
    (record) =>
      record.ownerId !== selectedOwnerId ||
      record.environment !== selectedEnvironment ||
      record.cluster !== selectedCluster ||
      normalizeGroupName(record.group) !== selectedGroup,
  );
  return [...scopedRecords, ...outsideScope];
}

function isLocalRecord(record: CommonConfigRecord): boolean {
  return record.id.startsWith('common-local-');
}

function createRecordId(): string {
  return `common-local-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function createTimestamp(): string {
  return new Date().toLocaleString();
}

function getCurrentUserName(): string {
  return localStorage.getItem(userNameStorageKey)?.trim() || defaultUserName;
}

function normalizeGroupLike(value: string): string {
  return value.trim().replace(/\s+/g, '-').toLowerCase();
}

function normalizeGroupName(value: string): string {
  return normalizeGroupLike(value) || 'platform';
}

function normalizeFormat(value: string): ConfigFormat {
  return formatOptions.some((format) => format.value === value) ? (value as ConfigFormat) : 'yaml';
}

function normalizeEnvironment(value: string): ConfigEnvironment {
  const normalized = value.trim().toLowerCase();

  if (normalized === 'staging') {
    return 'pre';
  }

  return environmentOptions.includes(normalized as ConfigEnvironment) ? (normalized as ConfigEnvironment) : 'prod';
}

function isSupportedEnvironment(value: string): boolean {
  return environmentOptions.includes(value.trim().toLowerCase() as ConfigEnvironment);
}

function renderFormatLabel(format: ConfigFormat): string {
  return formatOptions.find((item) => item.value === format)?.label ?? format.toUpperCase();
}

function renderStatusLabel(status: ConfigStatus): string {
  return status === 'published' ? '已发布' : '草稿';
}

function createValidationResult(ok: boolean, message: string, issues: ValidationIssue[] = []): ValidationResult {
  return { ok, message, issues };
}
