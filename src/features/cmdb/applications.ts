import { findBackend } from '../../app/backendDirectory';
import { normalizeError, requestBackend } from '../../app/httpClient';
import { escapeAttribute, escapeHtml } from '../../shared/html';
import type { HttpMethod, MetricTone, ModulePage, ModulePageDefinition } from '../../shared/types';

type CmdbEnvironment = 'dev' | 'uat' | 'pre' | 'prod';
type RemoteState = 'idle' | 'loading' | 'ready' | 'error';
type EditorMode = 'view' | 'create' | 'edit';

interface ApplicationNaming {
  organization: string;
  businessDomain: string;
  capabilityDomain: string;
  application: string;
  role: string;
}

interface ApplicationRecord {
  ciId: string;
  appId: string;
  appCode: string;
  appName: string;
  environment: CmdbEnvironment;
  status: string;
  lifecycle: string;
  ownerTeamCode: string;
  ownerTeamName: string;
  language: string;
  repositoryUrl: string;
  instanceCount: number;
  activeInstanceCount: number;
  labels: Record<string, string>;
  naming?: ApplicationNaming;
  createdAt: string;
  updatedAt: string;
  cacheVersion: number;
}

interface ApplicationListResponse {
  records: ApplicationRecord[];
  count: number;
  limit: number;
  offset: number;
}

interface ApplicationDeleteResponse {
  appId: string;
  success: boolean;
  message: string;
}

interface LabelParseResult {
  ok: boolean;
  labels: Record<string, string>;
  error: string;
}

const appIdStorageKey = 'stellcloud.current-app-id.v1';
const defaultAppId = 'stellhub.core.middleware.stellcloud.admin';
const environmentOptions: CmdbEnvironment[] = ['dev', 'uat', 'pre', 'prod'];
const pageSizeOptions = [10, 20, 50];

const statusOptions = [
  { value: 'active', label: '运行中' },
  { value: 'inactive', label: '已停用' },
  { value: 'archived', label: '已归档' },
];

const lifecycleOptions = [
  { value: 'managed', label: '已纳管' },
  { value: 'building', label: '建设中' },
  { value: 'maintenance', label: '维护中' },
  { value: 'retired', label: '已退役' },
];

const definition: ModulePageDefinition = {
  title: '应用管理',
  subtitle: '对接 AtlasAppController 维护应用主数据，支撑全局 appId、负责人、生命周期、技术栈和标签治理。',
  metrics: [],
  tableTitle: '应用主数据',
  table: { columns: [], rows: [] },
  actions: [],
};

let records: ApplicationRecord[] = [];
let totalCount = 0;
let pageLimit = 20;
let pageOffset = 0;
let selectedEnvironment: CmdbEnvironment | 'all' = 'all';
let selectedStatus = 'all';
let selectedSearch = '';
let selectedAppId = readSelectedAppIdFromLocation();
let selectedApplication: ApplicationRecord | undefined;
let editorMode: EditorMode = 'view';
let remoteState: RemoteState = 'idle';
let remoteError = '';
let formError = '';
let submitting = false;

const applicationsPage: ModulePage = {
  definition,
  renderContext() {
    return '';
  },
  render() {
    return '<section class="cmdb-workbench" data-cmdb-workbench></section>';
  },
  mount(container) {
    renderWorkbench(container);
    void refreshApplications(container);
  },
};

export default applicationsPage;

function renderWorkbench(container: HTMLElement): void {
  const workbench = container.querySelector<HTMLElement>('[data-cmdb-workbench]');

  if (!workbench) {
    return;
  }

  const editorRecord = getEditorRecord();
  workbench.innerHTML = `
    ${renderRemoteState()}
    ${renderCmdbToolbar()}
    ${renderCmdbMetrics()}
    <section class="cmdb-layout">
      <section class="panel cmdb-list-panel">
        <div class="section-heading">
          <div>
            <p class="section-kicker">Applications</p>
            <h2>应用清单</h2>
          </div>
          <span class="cmdb-count">${escapeHtml(String(totalCount))} 个应用</span>
        </div>
        ${renderApplicationList()}
        ${renderPagination()}
      </section>
      <section class="panel cmdb-editor-panel">
        ${editorRecord ? renderApplicationEditor(editorRecord) : renderEmptyEditor()}
      </section>
    </section>
  `;
  bindWorkbenchEvents(container);
}

function renderRemoteState(): string {
  if (remoteState === 'loading') {
    return '<section class="config-remote-panel is-loading"><span>正在同步 Atlas CMDB 应用数据...</span></section>';
  }

  if (remoteState === 'error') {
    return `<section class="config-remote-panel is-error"><span>${escapeHtml(remoteError)}</span></section>`;
  }

  return '';
}

function renderCmdbToolbar(): string {
  return `
    <section class="panel cmdb-toolbar" aria-label="CMDB search filters">
      <label class="config-field cmdb-search-field">
        <span>应用检索</span>
        <input data-cmdb-filter="search" value="${escapeAttribute(selectedSearch)}" placeholder="appId / 应用名 / 团队 / 仓库" />
      </label>
      <label class="config-field">
        <span>环境</span>
        <select data-cmdb-filter="environment">
          <option value="all" ${selectedEnvironment === 'all' ? 'selected' : ''}>全部环境</option>
          ${environmentOptions
            .map(
              (environment) => `
                <option value="${environment}" ${selectedEnvironment === environment ? 'selected' : ''}>
                  ${environment}
                </option>
              `,
            )
            .join('')}
        </select>
      </label>
      <label class="config-field">
        <span>状态</span>
        <select data-cmdb-filter="status">
          <option value="all" ${selectedStatus === 'all' ? 'selected' : ''}>全部状态</option>
          ${statusOptions
            .map(
              (status) => `
                <option value="${escapeAttribute(status.value)}" ${selectedStatus === status.value ? 'selected' : ''}>
                  ${escapeHtml(status.label)}
                </option>
              `,
            )
            .join('')}
        </select>
      </label>
      <label class="config-field">
        <span>分页</span>
        <select data-cmdb-filter="limit">
          ${pageSizeOptions
            .map((size) => `<option value="${size}" ${pageLimit === size ? 'selected' : ''}>${size} 条</option>`)
            .join('')}
        </select>
      </label>
      <div class="cmdb-toolbar-actions">
        <button class="secondary-action" type="button" data-cmdb-action="search">查询</button>
        <button class="secondary-action publish-action" type="button" data-cmdb-action="create">新建应用</button>
      </div>
    </section>
  `;
}

function renderCmdbMetrics(): string {
  const metrics: Array<{ label: string; value: string; tone: MetricTone }> = [
    { label: '应用总数', value: String(totalCount), tone: 'blue' },
    { label: '当前页活跃', value: String(records.filter((record) => record.status === 'active').length), tone: 'green' },
    { label: '实例总数', value: String(records.reduce((total, record) => total + record.instanceCount, 0)), tone: 'orange' },
    { label: '在线实例', value: String(records.reduce((total, record) => total + record.activeInstanceCount, 0)), tone: 'red' },
  ];

  return `
    <section class="metric-grid" aria-label="CMDB metrics">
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

function renderApplicationList(): string {
  if (records.length === 0) {
    return `
      <section class="cmdb-empty-state">
        <p>当前筛选条件下没有应用。</p>
        <button class="secondary-action publish-action" type="button" data-cmdb-action="create">新建应用</button>
      </section>
    `;
  }

  return `
    <div class="cmdb-app-table" role="table" aria-label="CMDB applications">
      <div class="cmdb-app-row cmdb-app-head" role="row">
        <span>应用</span>
        <span>环境</span>
        <span>负责人</span>
        <span>实例</span>
        <span>更新时间</span>
      </div>
      ${records.map((record) => renderApplicationRow(record)).join('')}
    </div>
  `;
}

function renderApplicationRow(record: ApplicationRecord): string {
  const active = record.appId === selectedAppId && editorMode !== 'create';

  return `
    <button class="cmdb-app-row ${active ? 'is-active' : ''}" type="button" data-cmdb-select="${escapeAttribute(record.appId)}" role="row">
      <span class="cmdb-app-identity">
        <strong>${escapeHtml(record.appName || record.appCode || record.appId)}</strong>
        <em>${escapeHtml(record.appId)}</em>
      </span>
      <span>
        <i class="cmdb-env">${escapeHtml(record.environment)}</i>
        <i class="cmdb-status">${escapeHtml(renderStatusLabel(record.status))}</i>
      </span>
      <span>${escapeHtml(record.ownerTeamName || record.ownerTeamCode || '-')}</span>
      <span>${escapeHtml(`${record.activeInstanceCount}/${record.instanceCount}`)}</span>
      <span>${escapeHtml(formatDateTime(record.updatedAt))}</span>
    </button>
  `;
}

function renderPagination(): string {
  const from = totalCount === 0 ? 0 : pageOffset + 1;
  const to = Math.min(pageOffset + pageLimit, totalCount);
  const hasPrevious = pageOffset > 0;
  const hasNext = pageOffset + pageLimit < totalCount;

  return `
    <div class="cmdb-pagination">
      <span>${escapeHtml(`${from}-${to} / ${totalCount}`)}</span>
      <div>
        <button class="secondary-action compact-action" type="button" data-cmdb-page="previous" ${hasPrevious ? '' : 'disabled'}>上一页</button>
        <button class="secondary-action compact-action" type="button" data-cmdb-page="next" ${hasNext ? '' : 'disabled'}>下一页</button>
      </div>
    </div>
  `;
}

function renderApplicationEditor(record: ApplicationRecord): string {
  const readonly = editorMode === 'view';
  const title = editorMode === 'create' ? '新建应用' : record.appName || record.appId;
  const naming = record.naming ?? deriveNaming(record.appId);

  return `
    <div class="section-heading">
      <div>
        <p class="section-kicker">${editorMode === 'create' ? 'Create Application' : 'Application Detail'}</p>
        <h2>${escapeHtml(title)}</h2>
      </div>
      <span class="config-status ${record.status === 'active' ? 'published' : 'draft'}">${escapeHtml(renderStatusLabel(record.status))}</span>
    </div>

    ${formError ? `<section class="validation-panel is-invalid"><h3>${escapeHtml(formError)}</h3></section>` : ''}

    <form class="cmdb-form" data-cmdb-form>
      <div class="config-field-grid">
        <label class="config-field">
          <span>appId</span>
          <input data-cmdb-field="appId" value="${escapeAttribute(record.appId)}" placeholder="stellhub.core.middleware.stellcloud.admin" ${editorMode === 'create' ? '' : 'disabled'} />
        </label>
        <label class="config-field">
          <span>应用编码</span>
          <input data-cmdb-field="appCode" value="${escapeAttribute(record.appCode)}" placeholder="stellcloud-admin" ${readonly ? 'disabled' : ''} />
        </label>
      </div>

      <label class="config-field">
        <span>应用名称</span>
        <input data-cmdb-field="appName" value="${escapeAttribute(record.appName)}" placeholder="StellCloud Admin" ${readonly ? 'disabled' : ''} />
      </label>

      <div class="config-field-grid">
        <label class="config-field">
          <span>环境</span>
          <select data-cmdb-field="environment" ${readonly ? 'disabled' : ''}>
            ${environmentOptions
              .map(
                (environment) => `
                  <option value="${environment}" ${record.environment === environment ? 'selected' : ''}>
                    ${environment}
                  </option>
                `,
              )
              .join('')}
          </select>
        </label>
        <label class="config-field">
          <span>状态</span>
          <select data-cmdb-field="status" ${readonly ? 'disabled' : ''}>
            ${renderSelectOptions(statusOptions, record.status)}
          </select>
        </label>
      </div>

      <div class="config-field-grid">
        <label class="config-field">
          <span>生命周期</span>
          <select data-cmdb-field="lifecycle" ${readonly ? 'disabled' : ''}>
            ${renderSelectOptions(lifecycleOptions, record.lifecycle)}
          </select>
        </label>
        <label class="config-field">
          <span>技术栈</span>
          <input data-cmdb-field="language" value="${escapeAttribute(record.language)}" placeholder="java / go / nodejs" ${readonly ? 'disabled' : ''} />
        </label>
      </div>

      <div class="config-field-grid">
        <label class="config-field">
          <span>团队编码</span>
          <input data-cmdb-field="ownerTeamCode" value="${escapeAttribute(record.ownerTeamCode)}" placeholder="platform-team" ${readonly ? 'disabled' : ''} />
        </label>
        <label class="config-field">
          <span>团队名称</span>
          <input data-cmdb-field="ownerTeamName" value="${escapeAttribute(record.ownerTeamName)}" placeholder="Platform Team" ${readonly ? 'disabled' : ''} />
        </label>
      </div>

      <label class="config-field">
        <span>代码仓库</span>
        <input data-cmdb-field="repositoryUrl" value="${escapeAttribute(record.repositoryUrl)}" placeholder="https://git.example.com/org/repo" ${readonly ? 'disabled' : ''} />
      </label>

      <label class="config-field">
        <span>标签</span>
        <textarea class="cmdb-label-editor" data-cmdb-field="labels" ${readonly ? 'disabled' : ''} spellcheck="false">${escapeHtml(labelsToText(record.labels))}</textarea>
      </label>
    </form>

    <section class="cmdb-naming-grid" aria-label="AppId naming">
      ${renderNamingItem('组织', naming.organization)}
      ${renderNamingItem('业务域', naming.businessDomain)}
      ${renderNamingItem('能力域', naming.capabilityDomain)}
      ${renderNamingItem('应用', naming.application)}
      ${renderNamingItem('角色', naming.role)}
    </section>

    <div class="editor-actions">
      ${renderEditorActions(record)}
    </div>

    <div class="config-meta">
      <span>CI ${escapeHtml(record.ciId || '-')}</span>
      <span>版本 ${escapeHtml(String(record.cacheVersion || 0))}</span>
      <span>创建 ${escapeHtml(formatDateTime(record.createdAt))}</span>
      <span>更新 ${escapeHtml(formatDateTime(record.updatedAt))}</span>
    </div>
  `;
}

function renderEditorActions(record: ApplicationRecord): string {
  if (editorMode === 'view') {
    return `
      <button class="secondary-action" type="button" data-cmdb-action="edit" ${record.appId ? '' : 'disabled'}>编辑</button>
      <button class="secondary-action danger-action" type="button" data-cmdb-action="delete" ${record.appId ? '' : 'disabled'}>删除</button>
      <button class="secondary-action" type="button" data-cmdb-action="reload-detail" ${record.appId ? '' : 'disabled'}>刷新详情</button>
    `;
  }

  return `
    <button class="secondary-action publish-action" type="button" data-cmdb-action="save" ${submitting ? 'disabled' : ''}>
      ${submitting ? '保存中...' : '保存应用'}
    </button>
    <button class="secondary-action" type="button" data-cmdb-action="cancel" ${submitting ? 'disabled' : ''}>取消</button>
    ${
      editorMode === 'edit'
        ? `<button class="secondary-action danger-action" type="button" data-cmdb-action="delete" ${submitting ? 'disabled' : ''}>删除</button>`
        : ''
    }
  `;
}

function renderNamingItem(label: string, value: string): string {
  return `
    <div>
      <span>${escapeHtml(label)}</span>
      <strong>${escapeHtml(value || '-')}</strong>
    </div>
  `;
}

function renderEmptyEditor(): string {
  return `
    <section class="cmdb-empty-state cmdb-editor-empty">
      <p>请选择一个应用查看详情，或新建应用。</p>
      <button class="secondary-action publish-action" type="button" data-cmdb-action="create">新建应用</button>
    </section>
  `;
}

function bindWorkbenchEvents(container: HTMLElement): void {
  container.querySelectorAll<HTMLButtonElement>('[data-cmdb-select]').forEach((row) => {
    row.addEventListener('click', () => {
      const appId = row.dataset.cmdbSelect ?? '';
      void selectApplication(container, appId);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-cmdb-action="create"]').forEach((button) => {
    button.addEventListener('click', () => {
      selectedApplication = createBlankApplication();
      selectedAppId = '';
      editorMode = 'create';
      formError = '';
      syncSelectedAppIdInLocation('');
      renderWorkbench(container);
    });
  });

  container.querySelector<HTMLButtonElement>('[data-cmdb-action="search"]')?.addEventListener('click', () => {
    readFilters(container);
    pageOffset = 0;
    void refreshApplications(container);
  });

  container.querySelector<HTMLInputElement>('[data-cmdb-filter="search"]')?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      readFilters(container);
      pageOffset = 0;
      void refreshApplications(container);
    }
  });

  container.querySelectorAll<HTMLSelectElement>('[data-cmdb-filter]').forEach((field) => {
    field.addEventListener('change', () => {
      readFilters(container);
      pageOffset = 0;
      void refreshApplications(container);
    });
  });

  container.querySelector<HTMLButtonElement>('[data-cmdb-action="edit"]')?.addEventListener('click', () => {
    editorMode = 'edit';
    formError = '';
    renderWorkbench(container);
  });

  container.querySelector<HTMLButtonElement>('[data-cmdb-action="cancel"]')?.addEventListener('click', () => {
    editorMode = 'view';
    formError = '';

    if (!selectedAppId) {
      selectedApplication = records[0];
      selectedAppId = selectedApplication?.appId ?? '';
      syncSelectedAppIdInLocation(selectedAppId);
    }

    renderWorkbench(container);
  });

  container.querySelector<HTMLButtonElement>('[data-cmdb-action="save"]')?.addEventListener('click', () => {
    void saveApplication(container);
  });

  container.querySelector<HTMLButtonElement>('[data-cmdb-action="delete"]')?.addEventListener('click', () => {
    void deleteApplication(container);
  });

  container.querySelector<HTMLButtonElement>('[data-cmdb-action="reload-detail"]')?.addEventListener('click', () => {
    if (selectedAppId) {
      void selectApplication(container, selectedAppId);
    }
  });

  container.querySelector<HTMLButtonElement>('[data-cmdb-page="previous"]')?.addEventListener('click', () => {
    pageOffset = Math.max(0, pageOffset - pageLimit);
    void refreshApplications(container);
  });

  container.querySelector<HTMLButtonElement>('[data-cmdb-page="next"]')?.addEventListener('click', () => {
    pageOffset += pageLimit;
    void refreshApplications(container);
  });
}

async function refreshApplications(container: HTMLElement): Promise<void> {
  remoteState = 'loading';
  remoteError = '';
  formError = '';
  renderWorkbench(container);

  try {
    const params = new URLSearchParams({
      limit: String(pageLimit),
      offset: String(pageOffset),
    });

    if (selectedEnvironment !== 'all') {
      params.set('environment', selectedEnvironment);
    }

    if (selectedStatus !== 'all') {
      params.set('status', selectedStatus);
    }

    if (selectedSearch.trim()) {
      params.set('search', selectedSearch.trim());
    }

    const response = await requestAtlasApi<ApplicationListResponse>(`/apps?${params.toString()}`);
    records = (response.records ?? []).map(normalizeApplication);
    totalCount = response.count ?? records.length;
    pageLimit = response.limit ?? pageLimit;
    pageOffset = response.offset ?? pageOffset;

    if (!records.some((record) => record.appId === selectedAppId)) {
      selectedAppId = records[0]?.appId ?? '';
    }

    selectedApplication = records.find((record) => record.appId === selectedAppId);
    editorMode = selectedApplication ? 'view' : editorMode === 'create' ? 'create' : 'view';
    remoteState = 'ready';
    syncSelectedAppIdInLocation(selectedAppId);
  } catch (error) {
    records = [];
    totalCount = 0;
    selectedApplication = editorMode === 'create' ? selectedApplication : undefined;
    remoteState = 'error';
    remoteError = `加载 stellcloud-control-plane Atlas 接口失败：${normalizeError(error)}`;
  }

  renderWorkbench(container);
}

async function selectApplication(container: HTMLElement, appId: string): Promise<void> {
  if (!appId) {
    return;
  }

  selectedAppId = appId;
  selectedApplication = records.find((record) => record.appId === appId);
  editorMode = 'view';
  formError = '';
  syncSelectedAppIdInLocation(appId);
  renderWorkbench(container);

  try {
    selectedApplication = normalizeApplication(await requestAtlasApi<ApplicationRecord>(`/apps/${encodeURIComponent(appId)}`));
    upsertApplication(selectedApplication);
    remoteState = 'ready';
    remoteError = '';
  } catch (error) {
    remoteState = 'error';
    remoteError = `加载应用详情失败：${normalizeError(error)}`;
  }

  renderWorkbench(container);
}

async function saveApplication(container: HTMLElement): Promise<void> {
  const current = getEditorRecord();

  if (!current) {
    return;
  }

  const labelsResult = parseLabels(readField(container, 'labels'));

  if (!labelsResult.ok) {
    formError = labelsResult.error;
    renderWorkbench(container);
    return;
  }

  const draft = readApplicationFromForm(container, current, labelsResult.labels);
  const validationError = validateApplication(draft);

  if (validationError) {
    formError = validationError;
    renderWorkbench(container);
    return;
  }

  submitting = true;
  formError = '';
  renderWorkbench(container);

  try {
    const payload = toRequestPayload(draft);
    const saved =
      editorMode === 'create'
        ? await requestAtlasApi<ApplicationRecord>('/apps', 'POST', payload)
        : await requestAtlasApi<ApplicationRecord>(`/apps/${encodeURIComponent(selectedAppId)}`, 'PUT', payload);

    selectedApplication = normalizeApplication(saved);
    selectedAppId = selectedApplication.appId;
    upsertApplication(selectedApplication);
    editorMode = 'view';
    remoteState = 'ready';
    remoteError = '';
    syncSelectedAppIdInLocation(selectedAppId);
  } catch (error) {
    formError = `保存失败，未写入 Atlas：${normalizeError(error)}`;
  } finally {
    submitting = false;
  }

  renderWorkbench(container);
}

async function deleteApplication(container: HTMLElement): Promise<void> {
  const current = getEditorRecord();

  if (!current?.appId) {
    return;
  }

  const confirmed = await confirmDeleteApplication(current);

  if (!confirmed) {
    return;
  }

  submitting = true;
  formError = '';
  renderWorkbench(container);

  try {
    const response = await requestAtlasApi<ApplicationDeleteResponse>(`/apps/${encodeURIComponent(current.appId)}`, 'DELETE');

    if (response && response.success === false) {
      throw new Error(response.message || 'Atlas 拒绝删除应用。');
    }

    records = records.filter((record) => record.appId !== current.appId);
    totalCount = Math.max(0, totalCount - 1);
    selectedApplication = records[0];
    selectedAppId = selectedApplication?.appId ?? '';
    editorMode = 'view';
    remoteState = 'ready';
    remoteError = '';
    syncSelectedAppIdInLocation(selectedAppId);
  } catch (error) {
    formError = `删除失败，未写入 Atlas：${normalizeError(error)}`;
  } finally {
    submitting = false;
  }

  renderWorkbench(container);
}

function confirmDeleteApplication(record: ApplicationRecord): Promise<boolean> {
  document.querySelector('[data-cmdb-confirm-modal]')?.remove();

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

    modal.className = 'cmdb-confirm-backdrop';
    modal.dataset.cmdbConfirmModal = 'true';
    modal.innerHTML = `
      <section class="cmdb-confirm-modal" role="dialog" aria-modal="true" aria-labelledby="cmdb-confirm-title">
        <div class="publish-confirm-header">
          <span class="publish-confirm-mark" aria-hidden="true"></span>
          <div>
            <p class="section-kicker">Delete Application</p>
            <h2 id="cmdb-confirm-title">删除应用主数据</h2>
          </div>
        </div>
        <p class="publish-confirm-message">
          即将删除 <strong>${escapeHtml(record.appName || record.appId)}</strong>。
          该操作会调用 Atlas CMDB 删除接口，请确认没有依赖该 appId 的治理、配置或网关数据。
        </p>
        <dl class="publish-confirm-detail">
          <div>
            <dt>appId</dt>
            <dd>${escapeHtml(record.appId)}</dd>
          </div>
          <div>
            <dt>环境</dt>
            <dd>${escapeHtml(record.environment)}</dd>
          </div>
          <div>
            <dt>负责人</dt>
            <dd>${escapeHtml(record.ownerTeamName || record.ownerTeamCode || '-')}</dd>
          </div>
        </dl>
        <div class="publish-confirm-actions">
          <button class="secondary-action" type="button" data-cmdb-confirm-action="cancel">取消</button>
          <button class="secondary-action danger-action" type="button" data-cmdb-confirm-action="confirm">确认删除</button>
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
    modal.querySelector<HTMLButtonElement>('[data-cmdb-confirm-action="cancel"]')?.addEventListener('click', () => close(false));
    modal.querySelector<HTMLButtonElement>('[data-cmdb-confirm-action="confirm"]')?.addEventListener('click', () => close(true));
    modal.querySelector<HTMLButtonElement>('[data-cmdb-confirm-action="confirm"]')?.focus();
  });
}

async function requestAtlasApi<T>(path: string, method: HttpMethod = 'GET', body?: unknown): Promise<T> {
  const response = await requestBackend(
    findBackend('stellatlas'),
    method,
    path,
    body === undefined ? undefined : JSON.stringify(body),
    getCurrentAppId(),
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

function readFilters(container: HTMLElement): void {
  selectedSearch = readFilterValue(container, 'search').trim();
  selectedEnvironment = normalizeEnvironmentFilter(readFilterValue(container, 'environment'));
  selectedStatus = readFilterValue(container, 'status') || 'all';
  pageLimit = normalizePageLimit(readFilterValue(container, 'limit'));
}

function readApplicationFromForm(
  container: HTMLElement,
  current: ApplicationRecord,
  labels: Record<string, string>,
): ApplicationRecord {
  const appId = editorMode === 'create' ? readField(container, 'appId').trim() : current.appId;

  return {
    ...current,
    appId,
    appCode: readField(container, 'appCode').trim(),
    appName: readField(container, 'appName').trim(),
    environment: normalizeEnvironment(readField(container, 'environment')),
    status: readField(container, 'status').trim(),
    lifecycle: readField(container, 'lifecycle').trim(),
    ownerTeamCode: readField(container, 'ownerTeamCode').trim(),
    ownerTeamName: readField(container, 'ownerTeamName').trim(),
    language: readField(container, 'language').trim(),
    repositoryUrl: readField(container, 'repositoryUrl').trim(),
    labels,
    naming: deriveNaming(appId),
  };
}

function validateApplication(record: ApplicationRecord): string {
  if (!isValidAppId(record.appId)) {
    return 'appId 必须是五段式格式：organization.businessDomain.capabilityDomain.application.role。';
  }

  if (!record.appName) {
    return '应用名称不能为空。';
  }

  if (!record.environment) {
    return '环境不能为空。';
  }

  if (!record.status) {
    return '状态不能为空。';
  }

  if (!record.lifecycle) {
    return '生命周期不能为空。';
  }

  if (record.repositoryUrl && !/^https?:\/\/.+/i.test(record.repositoryUrl)) {
    return '代码仓库需要使用 http 或 https 地址。';
  }

  const labelsResult = parseLabels(labelsToText(record.labels));

  if (!labelsResult.ok) {
    return labelsResult.error;
  }

  return '';
}

function toRequestPayload(record: ApplicationRecord): Record<string, unknown> {
  return {
    appId: record.appId,
    appCode: record.appCode,
    appName: record.appName,
    environment: record.environment,
    status: record.status,
    lifecycle: record.lifecycle,
    ownerTeamCode: record.ownerTeamCode,
    ownerTeamName: record.ownerTeamName,
    language: record.language,
    repositoryUrl: record.repositoryUrl,
    labels: record.labels,
  };
}

function getEditorRecord(): ApplicationRecord | undefined {
  if (editorMode === 'create') {
    return selectedApplication ?? createBlankApplication();
  }

  return selectedApplication ?? records.find((record) => record.appId === selectedAppId);
}

function upsertApplication(application: ApplicationRecord): void {
  const index = records.findIndex((record) => record.appId === application.appId);

  if (index >= 0) {
    records = records.map((record) => (record.appId === application.appId ? application : record));
  } else {
    records = [application, ...records];
    totalCount += 1;
  }
}

function normalizeApplication(record: Partial<ApplicationRecord>): ApplicationRecord {
  const appId = toText(record.appId);

  return {
    ciId: toText(record.ciId),
    appId,
    appCode: toText(record.appCode) || deriveAppCode(appId),
    appName: toText(record.appName),
    environment: normalizeEnvironment(toText(record.environment)),
    status: toText(record.status) || 'active',
    lifecycle: toText(record.lifecycle) || 'managed',
    ownerTeamCode: toText(record.ownerTeamCode),
    ownerTeamName: toText(record.ownerTeamName),
    language: toText(record.language),
    repositoryUrl: toText(record.repositoryUrl),
    instanceCount: toNumber(record.instanceCount),
    activeInstanceCount: toNumber(record.activeInstanceCount),
    labels: normalizeLabels(record.labels),
    naming: normalizeNaming(record.naming, appId),
    createdAt: toText(record.createdAt),
    updatedAt: toText(record.updatedAt),
    cacheVersion: toNumber(record.cacheVersion),
  };
}

function createBlankApplication(): ApplicationRecord {
  return {
    ciId: '',
    appId: '',
    appCode: '',
    appName: '',
    environment: 'dev',
    status: 'active',
    lifecycle: 'managed',
    ownerTeamCode: '',
    ownerTeamName: '',
    language: 'java',
    repositoryUrl: '',
    instanceCount: 0,
    activeInstanceCount: 0,
    labels: {},
    naming: undefined,
    createdAt: '',
    updatedAt: '',
    cacheVersion: 0,
  };
}

function parseLabels(value: string): LabelParseResult {
  const labels: Record<string, string> = {};
  const lines = value.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');

  for (const [index, rawLine] of lines.entries()) {
    const line = rawLine.trim();

    if (!line) {
      continue;
    }

    const separatorIndex = findLabelSeparator(line);

    if (separatorIndex < 1) {
      return {
        ok: false,
        labels: {},
        error: `标签第 ${index + 1} 行需要使用 key=value 或 key: value 格式。`,
      };
    }

    const key = line.slice(0, separatorIndex).trim();
    const labelValue = line.slice(separatorIndex + 1).trim();

    if (!key) {
      return {
        ok: false,
        labels: {},
        error: `标签第 ${index + 1} 行的 key 不能为空。`,
      };
    }

    labels[key] = labelValue;
  }

  return { ok: true, labels, error: '' };
}

function labelsToText(labels: Record<string, string>): string {
  return Object.entries(labels)
    .map(([key, value]) => `${key}=${value}`)
    .join('\n');
}

function findLabelSeparator(line: string): number {
  const equalIndex = line.indexOf('=');
  const colonIndex = line.indexOf(':');

  if (equalIndex === -1) {
    return colonIndex;
  }

  if (colonIndex === -1) {
    return equalIndex;
  }

  return Math.min(equalIndex, colonIndex);
}

function renderSelectOptions(options: Array<{ value: string; label: string }>, current: string): string {
  const hasCurrent = options.some((option) => option.value === current);
  const allOptions = hasCurrent || !current ? options : [{ value: current, label: current }, ...options];

  return allOptions
    .map(
      (option) => `
        <option value="${escapeAttribute(option.value)}" ${option.value === current ? 'selected' : ''}>
          ${escapeHtml(option.label)}
        </option>
      `,
    )
    .join('');
}

function normalizeLabels(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }

  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([key, labelValue]) => [key, String(labelValue ?? '')]),
  );
}

function normalizeNaming(value: ApplicationNaming | undefined, appId: string): ApplicationNaming | undefined {
  if (!value) {
    return isValidAppId(appId) ? deriveNaming(appId) : undefined;
  }

  return {
    organization: toText(value.organization),
    businessDomain: toText(value.businessDomain),
    capabilityDomain: toText(value.capabilityDomain),
    application: toText(value.application),
    role: toText(value.role),
  };
}

function deriveNaming(appId: string): ApplicationNaming {
  const [organization = '', businessDomain = '', capabilityDomain = '', application = '', role = ''] = appId.split('.');

  return {
    organization,
    businessDomain,
    capabilityDomain,
    application,
    role,
  };
}

function deriveAppCode(appId: string): string {
  const naming = deriveNaming(appId);
  return [naming.application, naming.role].filter(Boolean).join('-');
}

function readField(container: HTMLElement, field: string): string {
  return (
    container.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(`[data-cmdb-field="${field}"]`)
      ?.value ?? ''
  );
}

function readFilterValue(container: HTMLElement, field: string): string {
  return (
    container.querySelector<HTMLInputElement | HTMLSelectElement>(`[data-cmdb-filter="${field}"]`)?.value ?? ''
  );
}

function normalizeEnvironment(value: string): CmdbEnvironment {
  const normalized = value.trim().toLowerCase();

  if (normalized === 'staging') {
    return 'pre';
  }

  return environmentOptions.includes(normalized as CmdbEnvironment) ? (normalized as CmdbEnvironment) : 'prod';
}

function normalizeEnvironmentFilter(value: string): CmdbEnvironment | 'all' {
  return value === 'all' ? 'all' : normalizeEnvironment(value);
}

function normalizePageLimit(value: string): number {
  const parsed = Number(value);
  return pageSizeOptions.includes(parsed) ? parsed : 20;
}

function isValidAppId(value: string): boolean {
  const segments = value.trim().split('.');
  return segments.length === 5 && segments.every((segment) => segment.length > 0);
}

function renderStatusLabel(status: string): string {
  return statusOptions.find((option) => option.value === status)?.label ?? status;
}

function formatDateTime(value: string): string {
  if (!value) {
    return '-';
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return date.toLocaleString();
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

function getCurrentAppId(): string {
  return normalizeAppId(new URLSearchParams(window.location.search).get('appId') ?? localStorage.getItem(appIdStorageKey) ?? defaultAppId);
}

function normalizeAppId(value: string): string {
  const normalized = value.trim();
  return isValidAppId(normalized) ? normalized : defaultAppId;
}

function readSelectedAppIdFromLocation(): string {
  return new URLSearchParams(window.location.search).get('cmdbAppId') ?? '';
}

function syncSelectedAppIdInLocation(appId: string): void {
  const params = new URLSearchParams(window.location.search);

  if (appId) {
    params.set('cmdbAppId', appId);
  } else {
    params.delete('cmdbAppId');
  }

  const nextUrl = `${window.location.pathname}?${params.toString()}`;

  if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
    window.history.replaceState({}, '', nextUrl);
  }
}

function toText(value: unknown): string {
  return typeof value === 'string' ? value : value == null ? '' : String(value);
}

function toNumber(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}
