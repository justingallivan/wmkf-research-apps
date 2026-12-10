/** The probe worker's sole HTTP transport. Service-resolved scope is held in memory. */
const { GUID } = require('./workbench-document-baseline.cjs');
function checkedFetch({ origin, tenant, siteUrl, scope, send, stats, activated, registrySelect, boardType }) {
  const site = new URL(siteUrl);
  const siteLookup = '/v1.0/sites/' + site.host + ':' + site.pathname;
  let stopped;
  let lastFailedUrl;
  let nextGraphPage;
  let registryChain;
  function uniqueKeys(params) {
    const keys = [...params.keys()];
    return keys.length === new Set(keys).size;
  }
  function stop(reason) {
    stopped ||= reason;
    throw Error(stopped);
  }
  function dataversePath(url) {
    const entity = url.pathname.replace(/^\/api\/data\/v9\.2\//, '');
    const params = url.searchParams;
    const filter = params.get('$filter');
    const select = params.get('$select');
    if (!uniqueKeys(params)) return false;
    if (entity === 'akoya_requests(' + scope.id + ')') {
      return params.size === 2 && select === 'akoya_requestid,akoya_requestnum' &&
        params.get('$expand') === 'wmkf_GrantCycle($select=wmkf_cyclecode)';
    }
    if (!filter || params.get('$count') !== 'true') return false;
    if (entity === 'wmkf_requestdocuments') {
      const expected = '_wmkf_request_value eq ' + scope.id;
      if (filter !== expected && filter !== expected + ' and wmkf_artifacttype eq ' + boardType) return false;
      if (!registrySelect || select !== registrySelect || params.get('$orderby') !== 'createdon desc') return false;
      if (registryChain?.next) {
        return registryChain.next === url.href && registryChain.filter === filter &&
          registryChain.observation === scope.pages && !registryChain.seen.has(url.href) &&
          params.size === 5 && params.has('$skiptoken');
      }
      if (params.size !== 4) return false;
      registryChain = { next: null, filter, seen: new Set(), observation: scope.pages };
      return true;
    }
    if (entity !== 'sharepointdocumentlocations' || params.size !== 4 || params.get('$top') !== '10') return false;
    if (filter === "_regardingobjectid_value eq '" + scope.id + "'") return select === 'name,relativeurl,_parentsiteorlocation_value';
    if (select !== 'sharepointdocumentlocationid,relativeurl') return false;
    return filter.split(' or ').every(part => {
      const id = part.replace(/^sharepointdocumentlocationid eq /, '');
      return part.startsWith('sharepointdocumentlocationid eq ') && GUID.test(id) && scope.parents?.has(id);
    });
  }
  function graphPath(url) {
    if (url.pathname === siteLookup || (scope.siteId && url.pathname === '/v1.0/sites/' + scope.siteId + '/drives')) return !url.search;
    if (!scope.walk || !scope.driveId) return false;
    const prefix = '/v1.0/drives/' + scope.driveId + '/';
    if (!url.pathname.startsWith(prefix) || !url.pathname.endsWith('/children')) return false;
    const path = decodeURIComponent(url.pathname.slice(prefix.length));
    if (path.split('/').some(segment => ['.', '..'].includes(segment)) || /[\\\x00-\x1f]/.test(path)) return false;
    if (!uniqueKeys(url.searchParams) || [...url.searchParams.keys()].some(k => !['$select', '$skiptoken', '$skipToken', '$top'].includes(k))) return false;
    const select = url.searchParams.get('$select');
    if (select && select !== 'name,size,lastModifiedDateTime,file,folder,webUrl,id') return false;
    const continuation = nextGraphPage?.url === url.href && nextGraphPage.walk === scope.walk;
    if (!continuation && (url.searchParams.has('$skiptoken') || url.searchParams.has('$skipToken') || !select)) return false;
    if (/^items\/[^/]+\/children$/.test(path)) return continuation;
    const root = 'root:/' + scope.walk.folder;
    return path === root + ':/children' || (path.startsWith(root + '/') && path.endsWith(':/children'));
  }
  async function guardedFetch(input, options = {}) {
    if (stopped) stop(stopped);
    let url;
    try { url = new URL(input); } catch { stop('request_denied'); }
    const method = (options.method || 'GET').toUpperCase();
    const counts = stats();
    if ([...new Headers(options.headers).keys()].some(h => ['x-http-method', 'x-http-method-override', 'x-method-override'].includes(h))) stop('request_denied');
    if (registryChain?.next && (registryChain.next !== url.href || url.origin !== origin || !url.pathname.endsWith('/wmkf_requestdocuments'))) stop('request_denied');
    if (url.username || url.password || url.hash) stop('request_denied');
    if (url.href === 'https://login.microsoftonline.com/' + tenant + '/oauth2/v2.0/token' && method === 'POST') {
      const form = new URLSearchParams(options.body);
      if (!uniqueKeys(form) || [...form.keys()].some(k => !['grant_type', 'scope', 'client_id', 'client_secret'].includes(k))) stop('request_denied');
      if (form.get('grant_type') !== 'client_credentials' || ![origin + '/.default', 'https://graph.microsoft.com/.default'].includes(form.get('scope'))) stop('request_denied');
      counts.tokenCalls++;
    } else {
      if (method !== 'GET' || options.body != null) stop('request_denied');
      if (url.origin === origin && dataversePath(url)) {
        if (!activated()) stop('interlock_unconfirmed');
        counts.dataverseCalls++;
      } else if (url.origin === 'https://graph.microsoft.com' && graphPath(url)) counts.graphCalls++;
      else stop('request_denied');
    }
    if (lastFailedUrl === url.href) counts.retryAttempts++;
    lastFailedUrl = null;
    let response;
    try { response = await send(url.href, { ...options, redirect: 'error' }); }
    catch { counts.unexpectedErrors++; stop('transport_failed'); }
    if (response.status === 429) { counts.throttles++; stop('throttled'); }
    if (response.status === 404 && url.origin === 'https://graph.microsoft.com' && scope.walk?.source === 'archive') {
      const rootPath = '/v1.0/drives/' + scope.driveId + '/root:/' + scope.walk.folder + ':/children';
      scope.firstPage404 = decodeURIComponent(url.pathname) === rootPath && nextGraphPage?.walk !== scope.walk;
    }
    if (response.ok) counts.successes++;
    else if (!(response.status === 404 && url.origin === 'https://graph.microsoft.com' && scope.walk?.source === 'archive')) {
      counts.unexpectedErrors++;
      if ([401, 403].includes(response.status)) stop('access_denied');
      if (response.status >= 500) stop('dependency_unavailable');
      stop('unexpected_http_status');
    }
    if (!response.ok) lastFailedUrl = url.href;
    const children = url.origin === 'https://graph.microsoft.com' && url.pathname.endsWith('/children');
    const registry = url.origin === origin && /\/(wmkf_requestdocuments|sharepointdocumentlocations)$/.test(url.pathname);
    if (response.ok && (children || registry)) {
      const walk = scope.walk;
      const json = response.json.bind(response);
      response.json = async () => {
        const page = await json();
        if (!Array.isArray(page.value)) stop('incomplete_inventory');
        const next = page['@odata.nextLink'];
        // Keep raw inputs private until hashing after the primary timer has stopped.
        // Page tokens can expire even when the physical inventory has stayed equivalent.
        scope.pages.push([url.pathname, page.value, page['@odata.count'], Boolean(next)]);
        if (children) nextGraphPage = { url: next, walk };
        if (url.pathname.endsWith('/wmkf_requestdocuments')) {
          registryChain.seen.add(url.href);
          if (next && (!page.value.length || registryChain.seen.has(next))) stop('incomplete_inventory');
          registryChain.next = next;
        }
        return page;
      };
    }
    return response;
  }
  return { fetch: guardedFetch, assertRunning() { if (stopped) stop(stopped); }, stop };
}
module.exports = { checkedFetch };
