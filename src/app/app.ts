import {
  findBackend,
  setBackendResult,
} from './backendDirectory';
import { normalizeError, requestBackend } from './httpClient';
import { findPlatformByPath, platforms } from './platforms';
import { escapeAttribute, escapeHtml } from '../shared/html';
import { renderModuleActions } from '../shared/modulePage';
import type { AppRoute, HttpMethod, ModulePage, ProductKey } from '../shared/types';
import homeHeroImageUrl from '../logo/logo.png';
import nebulaLogoUrl from '../logo/nebula.png';
import stellflowLogoUrl from '../logo/stellflow.png';
import stellorbitLogoUrl from '../logo/stellorbit.png';

const defaultAppId = 'stellhub.core.middleware.stellcloud.admin';
const appIdStorageKey = 'stellcloud.current-app-id.v1';
const defaultUserName = 'xiaoy';
const userNameStorageKey = 'stellcloud.current-user-name.v1';
const productLogos: Partial<Record<ProductKey, string>> = {
  stellnula: nebulaLogoUrl,
  stellflow: stellflowLogoUrl,
  stellorbit: stellorbitLogoUrl,
};

interface ApplicationOption {
  appId: string;
  appName: string;
  ownerTeamName: string;
  environment: string;
  status: string;
}

interface ApplicationListResponse {
  records?: ApplicationOption[];
}

type AppOptionsState = 'idle' | 'loading' | 'ready' | 'error';

let root: HTMLDivElement;
let isSidebarOpen = false;
let activeModulePage: ModulePage | undefined;
let appSelectorOpen = false;
let appSearchTerm = '';
let appOptionsState: AppOptionsState = 'idle';
let appOptionsError = '';
let appOptions: ApplicationOption[] = [createApplicationOption(defaultAppId)];

export function bootstrapApp(container: HTMLDivElement): void {
  root = container;
  ensureAppContextInLocation();
  window.addEventListener('popstate', () => {
    void render();
  });
  root.addEventListener('click', handleRootClick);
  window.addEventListener('keydown', handleWindowKeydown);
  void render();
}

async function render(): Promise<void> {
  ensureAppContextInLocation();
  const route = resolveRoute(window.location.pathname);
  ensureCanonicalRoute(route);
  document.title = resolveDocumentTitle(route);
  root.innerHTML = renderShell(route, await renderWorkspace(route));
  bindEvents();
  activeModulePage?.mount?.(root);
  void loadApplicationOptions();
}

function resolveRoute(pathname: string): AppRoute {
  const platform = findPlatformByPath(pathname);
  const module = platform?.modules.find((item) => item.path === pathname) ?? platform?.modules[0];

  if (platform && module) {
    return { kind: 'module', platform, module };
  }

  return { kind: 'overview' };
}

async function renderWorkspace(route: AppRoute): Promise<string> {
  activeModulePage = undefined;

  if (route.kind === 'module' && route.platform && route.module) {
    const page = (await route.module.load()).default;
    const backend = findBackend(route.platform.backendKey);
    const isConfiguration = route.platform.key === 'stellnula';
    const isServiceGovernance = route.platform.key === 'stellorbit';
    const shouldRenderPlatformHead = !isConfiguration && !isServiceGovernance;
    const hasOperations = page.definition.actions.length > 0;
    const contextMarkup = page.renderContext?.() ?? (isConfiguration || isServiceGovernance ? '' : renderApplicationScopePanel());
    activeModulePage = page;

    return `
      <section class="module-layout ${hasOperations ? '' : 'module-layout-wide'}">
        <div class="module-main">
          ${shouldRenderPlatformHead ? renderPlatformHead(route.platform.title, route.platform.subtitle, backend) : ''}

          ${contextMarkup}

          ${renderModuleTabs(route)}

          ${page.render()}
        </div>

        ${
          hasOperations
            ? `
              <aside class="panel operations-panel">
                ${renderModuleActions(page.definition, route.module.tabLabel)}
              </aside>
            `
            : ''
        }
      </section>
    `;
  }

  return renderOverview();
}

function renderShell(route: AppRoute, workspace: string): string {
  const appId = getCurrentAppId();

  return `
    <main class="app-shell ${isSidebarOpen ? 'is-sidebar-open' : 'is-sidebar-hidden'}">
      <aside class="sidebar" aria-label="StellCloud modules">
        <div class="sidebar-head">
          <a class="brand-block" href="${withAppContext('/')}" data-link>
            <span class="brand-mark">SC</span>
            <div>
              <p class="brand-title">StellCloud</p>
              <p class="brand-subtitle">Middleware Console</p>
            </div>
          </a>
          <button class="icon-action" data-action="toggle-nav" aria-label="Hide navigation">×</button>
        </div>
        <nav class="nav-list">
          ${platforms
            .map((platform) => {
              const active = route.platform?.key === platform.key ? 'is-active' : '';
              return `<a class="nav-item ${active}" href="${withAppContext(platform.modules[0].path)}" data-link>${platform.navLabel}</a>`;
            })
            .join('')}
        </nav>
        <section class="side-summary" aria-label="Application context">
          <p class="section-kicker">Current App</p>
          <strong>${escapeHtml(appId)}</strong>
          <span>全局应用标识</span>
        </section>
        </aside>

        <section class="workspace">
          <header class="topbar">
            <a class="topbar-home" href="${withAppContext('/')}" data-link aria-label="返回 StellCloud 首页">
              <img src="/favicon.png" alt="" />
            </a>
            ${renderApplicationSwitcher(appId)}
            ${renderTopbarContext(route)}
            <button class="user-name" data-action="toggle-nav" aria-label="打开导航">
              ${escapeHtml(getCurrentUserName())}
            </button>
          </header>
          <div class="workspace-frame" data-route="${resolveRouteKey(route)}">
            ${workspace}
          </div>
        </section>
    </main>
  `;
}

function renderTopbarContext(route: AppRoute): string {
  if (route.kind === 'module' && route.platform && route.module) {
    const backend = findBackend(route.platform.backendKey);
    const pageTitle = resolveTopbarPageTitle(route);

    return `
      <div class="topbar-context">
        <p class="section-kicker">${escapeHtml(backend.name.toUpperCase())} / ${escapeHtml(backend.domain)}</p>
        <h1>${escapeHtml(pageTitle)}</h1>
      </div>
    `;
  }

  return `
    <div class="topbar-context">
      <p class="section-kicker">StellCloud</p>
      <h1>平台入口</h1>
    </div>
  `;
}

function renderModuleTabs(route: AppRoute): string {
  if (!route.platform || !route.module) {
    return '';
  }

  return `
    <section class="module-tabs" aria-label="${escapeAttribute(route.platform.title)} submodules">
      ${route.platform.modules
        .map(
          (item) => `
            <a class="module-tab ${item.id === route.module?.id ? 'is-active' : ''}" href="${withAppContext(item.path)}" data-link>
              ${item.tabLabel}
            </a>
          `,
        )
        .join('')}
    </section>
  `;
}

function renderPlatformHead(title: string, subtitle: string, backend: ReturnType<typeof findBackend>): string {
  return `
    <section class="panel module-head">
      <div>
        <p class="section-kicker">${escapeHtml(backend.name)} / ${escapeHtml(backend.domain)}</p>
        <h2>${escapeHtml(title)}</h2>
        <p>${escapeHtml(subtitle)}</p>
      </div>
      <div class="status-pill service-state">
        <span class="state-copy">
          <i class="status-dot ${backend.status}"></i>
          <span>${renderBackendStatusLabel(backend.status)}</span>
        </span>
        <button class="secondary-action compact-action" data-action="check-one" data-product="${backend.key}">
          检查状态
        </button>
      </div>
    </section>
  `;
}

function renderApplicationSwitcher(currentAppId: string): string {
  return `
    <section class="app-switcher ${appSelectorOpen ? 'is-open' : ''}" data-app-switcher>
      <button
        class="app-switcher-trigger"
        type="button"
        data-action="toggle-app-switcher"
        aria-haspopup="listbox"
        aria-expanded="${appSelectorOpen ? 'true' : 'false'}"
      >
        <span>
          <small>应用视角</small>
          <strong>${escapeHtml(currentAppId)}</strong>
        </span>
        <i aria-hidden="true">⌄</i>
      </button>
      ${
        appSelectorOpen
          ? `
            <div class="app-switcher-popover">
              <label class="app-switcher-search">
                <span>搜索应用</span>
                <input data-app-search value="${escapeAttribute(appSearchTerm)}" placeholder="输入 appId、名称或团队" autocomplete="off" />
              </label>
              <div class="app-switcher-options" data-app-options role="listbox">
                ${renderApplicationOptions(currentAppId)}
              </div>
            </div>
          `
          : ''
      }
    </section>
  `;
}

function renderApplicationOptions(currentAppId: string): string {
  const options = findMatchedApplicationOptions(currentAppId);

  if (appOptionsState === 'loading') {
    return '<p class="app-switcher-state">正在加载 CMDB 应用列表...</p>';
  }

  if (options.length === 0) {
    return `
      <p class="app-switcher-state">没有匹配的应用。</p>
      ${renderApplicationOption(createApplicationOption(currentAppId), currentAppId)}
    `;
  }

  return `
    ${appOptionsState === 'error' ? `<p class="app-switcher-state is-error">${escapeHtml(appOptionsError)}</p>` : ''}
    ${options.map((option) => renderApplicationOption(option, currentAppId)).join('')}
  `;
}

function renderApplicationOption(option: ApplicationOption, currentAppId: string): string {
  const selected = option.appId === currentAppId;

  return `
    <button class="app-switcher-option ${selected ? 'is-selected' : ''}" type="button" data-app-option="${escapeAttribute(option.appId)}" role="option" aria-selected="${selected ? 'true' : 'false'}">
      <span>
        <strong>${escapeHtml(option.appId)}</strong>
        <small>${escapeHtml(option.appName || option.ownerTeamName || '未命名应用')}</small>
      </span>
      <em>${escapeHtml(option.environment || '-')}</em>
    </button>
  `;
}

function resolveTopbarPageTitle(route: AppRoute): string {
  if (route.platform?.key === 'stellnula' && route.module?.id === 'app-config') {
    return '应用配置';
  }

  return route.module?.tabLabel ?? '平台入口';
}

function renderOverview(): string {
  return `
    <section class="home-hero" style="--home-bg: url('${escapeAttribute(homeHeroImageUrl)}')">
      <div class="home-hero-copy">
        <p class="section-kicker">StellCloud Console</p>
        <h2>
          <span>面向应用的</span>
          <strong>中间件控制台</strong>
        </h2>
        <p>
          统一进入 CMDB、服务治理、配置中心、日志平台、消息队列和 API 网关。
        </p>
      </div>
    </section>

    <section class="product-strip" aria-label="Product domains">
      ${platforms
        .map((platform) => {
          const backend = findBackend(platform.backendKey);
          return `
            <a class="product-tile" href="${withAppContext(platform.modules[0].path)}" data-link>
              <span class="product-tile-head">
                ${renderProductLogo(platform.key, platform.navLabel)}
                <span class="product-tile-title">
                  <span class="tile-domain">${backend.domain}</span>
                  <strong>${platform.navLabel}</strong>
                </span>
              </span>
              <span class="product-tile-copy">${platform.subtitle}</span>
              <span class="tile-entry">进入控制台</span>
            </a>
          `;
        })
        .join('')}
    </section>
  `;
}

function renderProductLogo(key: ProductKey, label: string): string {
  const logo = productLogos[key];

  if (logo) {
    return `<img class="product-logo" src="${escapeAttribute(logo)}" alt="${escapeAttribute(label)}" />`;
  }

  return `<span class="product-logo-fallback">${escapeHtml(label.slice(0, 2))}</span>`;
}

function renderApplicationScopePanel(): string {
  const appId = getCurrentAppId();

  return `
    <section class="app-scope-panel" aria-label="Application context">
      <div>
        <p class="section-kicker">应用视角</p>
        <h2>${escapeHtml(appId)}</h2>
      </div>
    </section>
  `;
}

function renderBackendStatusLabel(status: ReturnType<typeof findBackend>['status']): string {
  if (status === 'online') {
    return '运行正常';
  }

  if (status === 'degraded') {
    return '需要关注';
  }

  if (status === 'offline') {
    return '连接异常';
  }

  return '未检查';
}

function bindEvents(): void {
  document.querySelectorAll<HTMLAnchorElement>('[data-link]').forEach((link) => {
    link.addEventListener('click', (event) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }

      event.preventDefault();
      navigate(link.pathname, link.search);
    });
  });

  document.querySelectorAll<HTMLButtonElement>('[data-action="toggle-nav"]').forEach((button) => {
    button.addEventListener('click', () => {
      isSidebarOpen = !isSidebarOpen;
      void render();
    });
  });

  bindApplicationSwitcherEvents();

  document.querySelectorAll<HTMLButtonElement>('[data-action="check-one"]').forEach((button) => {
    button.addEventListener('click', () => {
      button.textContent = '检查中...';
      button.disabled = true;
      void checkBackend(button.dataset.product as ProductKey);
    });
  });

  document.querySelectorAll<HTMLButtonElement>('[data-action="simulate"]').forEach((button) => {
    button.addEventListener('click', () => {
      button.textContent = `${button.dataset.operation ?? '已触发'}`;
    });
  });
}

function bindApplicationSwitcherEvents(): void {
  const switcher = document.querySelector<HTMLElement>('[data-app-switcher]');

  if (!switcher) {
    return;
  }

  document.querySelector<HTMLButtonElement>('[data-action="toggle-app-switcher"]')?.addEventListener('click', () => {
    appSelectorOpen = !appSelectorOpen;
    appSearchTerm = appSelectorOpen ? appSearchTerm : '';
    void render();
  });

  switcher.querySelector<HTMLInputElement>('[data-app-search]')?.addEventListener('input', (event) => {
    appSearchTerm = (event.currentTarget as HTMLInputElement).value;
    renderApplicationOptionsInPlace();
  });

  switcher.addEventListener('click', (event) => {
    const option = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-app-option]');

    if (!option) {
      return;
    }

    switchApplication(option.dataset.appOption ?? defaultAppId);
  });

  switcher.querySelector<HTMLInputElement>('[data-app-search]')?.focus();
}

function handleRootClick(event: MouseEvent): void {
  if (!appSelectorOpen || (event.target as HTMLElement).closest('[data-app-switcher]')) {
    return;
  }

  closeApplicationSwitcher();
}

function handleWindowKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && appSelectorOpen) {
    closeApplicationSwitcher();
  }
}

function closeApplicationSwitcher(): void {
  appSelectorOpen = false;
  appSearchTerm = '';
  void render();
}

function renderApplicationOptionsInPlace(): void {
  const options = document.querySelector<HTMLElement>('[data-app-options]');

  if (!options) {
    return;
  }

  options.innerHTML = renderApplicationOptions(getCurrentAppId());
}

function navigate(pathname: string, search = ''): void {
  const nextSearch = normalizeSearch(search);
  const nextUrl = `${pathname}${nextSearch}`;

  isSidebarOpen = false;

  if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
    window.history.pushState({}, '', nextUrl);
  }

  void render();
}

function switchApplication(value: string): void {
  const appId = normalizeAppId(value);
  const params = new URLSearchParams(window.location.search);

  params.set('appId', appId);
  params.delete('configId');
  params.delete('cmdbAppId');
  saveCurrentAppId(appId);
  appSelectorOpen = false;
  appSearchTerm = '';
  window.history.pushState({}, '', `${window.location.pathname}?${params.toString()}`);
  void render();
}

function getCurrentAppId(): string {
  const queryValue = new URLSearchParams(window.location.search).get('appId');
  const storedValue = localStorage.getItem(appIdStorageKey);
  const appId = normalizeAppId(queryValue ?? storedValue ?? defaultAppId);

  saveCurrentAppId(appId);
  return appId;
}

function getCurrentUserName(): string {
  return localStorage.getItem(userNameStorageKey)?.trim() || defaultUserName;
}

function ensureAppContextInLocation(): void {
  const params = new URLSearchParams(window.location.search);
  const normalizedAppId = normalizeAppId(params.get('appId') ?? localStorage.getItem(appIdStorageKey) ?? defaultAppId);
  const before = params.toString();

  params.set('appId', normalizedAppId);
  saveCurrentAppId(normalizedAppId);

  if (params.toString() !== before) {
    window.history.replaceState({}, '', `${window.location.pathname}?${params.toString()}`);
  }
}

function saveCurrentAppId(appId: string): void {
  localStorage.setItem(appIdStorageKey, appId);
}

function normalizeAppId(value: string): string {
  const normalized = value.trim();
  const segments = normalized.split('.');

  if (segments.length === 5 && segments.every((segment) => segment.length > 0)) {
    return normalized;
  }

  return defaultAppId;
}

function ensureCanonicalRoute(route: AppRoute): void {
  if (route.kind === 'module' && route.module && window.location.pathname !== route.module.path) {
    window.history.replaceState({}, '', `${route.module.path}${normalizeSearch(window.location.search)}`);
  }
}

function normalizeSearch(search: string): string {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);

  if (!params.has('appId')) {
    params.set('appId', getCurrentAppId());
  } else {
    params.set('appId', normalizeAppId(params.get('appId') ?? ''));
  }

  return `?${params.toString()}`;
}

function withAppContext(pathname: string): string {
  return `${pathname}?appId=${encodeURIComponent(getCurrentAppId())}`;
}

function resolveDocumentTitle(route: AppRoute): string {
  if (route.kind === 'module' && route.platform && route.module) {
    return `${route.module.tabLabel} · ${route.platform.navLabel} · StellCloud`;
  }

  return 'StellCloud';
}

function resolveRouteKey(route: AppRoute): string {
  if (route.kind === 'module' && route.platform && route.module) {
    return `${route.platform.key}-${route.module.id}`;
  }

  return route.kind;
}

async function checkBackend(product: ProductKey): Promise<void> {
  const backend = findBackend(product);
  const startedAt = performance.now();

  try {
    const response = await requestBackend(backend, 'GET', backend.healthPath, undefined, getCurrentAppId());
    setBackendResult(product, response.ok ? 'online' : 'degraded', {
      latencyMs: Math.round(performance.now() - startedAt),
      lastError: response.ok ? undefined : `HTTP ${response.status}`,
    });
  } catch (error) {
    setBackendResult(product, 'offline', { lastError: normalizeError(error) });
  }

  void render();
}

async function loadApplicationOptions(): Promise<void> {
  if (appOptionsState !== 'idle') {
    return;
  }

  appOptionsState = 'loading';

  try {
    const response = await requestAtlasApi<ApplicationListResponse>('/apps?limit=100&offset=0');
    appOptions = normalizeApplicationOptions(response.records ?? []);
    appOptionsState = 'ready';
    appOptionsError = '';
  } catch (error) {
    appOptions = normalizeApplicationOptions([]);
    appOptionsState = 'error';
    appOptionsError = `CMDB 应用列表暂不可用：${normalizeError(error)}`;
  }

  if (appSelectorOpen) {
    renderApplicationOptionsInPlace();
  }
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

function normalizeApplicationOptions(records: Array<Partial<ApplicationOption>>): ApplicationOption[] {
  const current = createApplicationOption(getCurrentAppId());
  const normalized = records
    .map((record) => createApplicationOption(record.appId ?? '', record))
    .filter((record) => isValidAppId(record.appId));
  const merged = [current, ...normalized];
  const deduped = new Map<string, ApplicationOption>();

  merged.forEach((record) => {
    deduped.set(record.appId, { ...deduped.get(record.appId), ...record });
  });

  return Array.from(deduped.values());
}

function findMatchedApplicationOptions(currentAppId: string): ApplicationOption[] {
  const current = createApplicationOption(currentAppId);
  const merged = normalizeApplicationOptions([current, ...appOptions]);
  const keyword = appSearchTerm.trim();

  if (!keyword) {
    return merged.slice(0, 40);
  }

  return merged
    .filter((option) => fuzzyMatch([option.appId, option.appName, option.ownerTeamName, option.environment, option.status].join(' '), keyword))
    .slice(0, 40);
}

function createApplicationOption(appId: string, record?: Partial<ApplicationOption>): ApplicationOption {
  return {
    appId: appId.trim(),
    appName: record?.appName ?? '',
    ownerTeamName: record?.ownerTeamName ?? '',
    environment: record?.environment ?? '',
    status: record?.status ?? '',
  };
}

function fuzzyMatch(value: string, keyword: string): boolean {
  const normalizedValue = normalizeSearchText(value);
  const terms = normalizeSearchText(keyword).split(/\s+/).filter(Boolean);

  return terms.every((term) => normalizedValue.includes(term) || isSubsequence(normalizedValue, term));
}

function isSubsequence(value: string, keyword: string): boolean {
  let position = 0;

  for (const char of value) {
    if (char === keyword[position]) {
      position += 1;
    }

    if (position === keyword.length) {
      return true;
    }
  }

  return keyword.length === 0;
}

function normalizeSearchText(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]+/g, ' ').trim();
}

function isValidAppId(value: string): boolean {
  const segments = value.trim().split('.');
  return segments.length === 5 && segments.every((segment) => segment.length > 0);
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
