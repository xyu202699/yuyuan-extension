const REMOTE_MANIFEST_URL = 'https://raw.githubusercontent.com/xyu202699/yuyuan-extension/main/manifest.json';
const EXTENSION_FOLDER = 'yuyuan-extension';

let activeCheck = null;

export function compareVersions(left, right) {
    const normalize = value => String(value || '')
        .trim()
        .replace(/^v/i, '')
        .split(/[+-]/, 1)[0]
        .split('.')
        .map(part => Number.parseInt(part, 10) || 0);
    const a = normalize(left);
    const b = normalize(right);
    const length = Math.max(a.length, b.length, 3);
    for (let index = 0; index < length; index++) {
        const difference = (a[index] || 0) - (b[index] || 0);
        if (difference !== 0) return difference > 0 ? 1 : -1;
    }
    return 0;
}

async function requestHeaders() {
    const module = await import('/script.js');
    if (typeof module.getRequestHeaders !== 'function') throw new Error('当前 SillyTavern 没有提供扩展更新接口');
    return module.getRequestHeaders();
}

async function findInstallation(root) {
    const response = await root.fetch('/api/extensions/discover', { cache: 'no-store' });
    if (!response.ok) throw new Error(`无法读取扩展列表（${response.status}）`);
    const extensions = await response.json();
    const item = Array.isArray(extensions) ? extensions.find(extension => {
        const name = String(extension?.name || '').replace(/\\/g, '/');
        return name === EXTENSION_FOLDER || name === `third-party/${EXTENSION_FOLDER}`;
    }) : null;
    if (!item) throw new Error('酒馆扩展列表里没有找到芋圆小屋♡°.•');
    const name = String(item.name || '').replace(/^third-party/, '');
    return { extensionName: name, global: item.type === 'global' };
}

async function readVersion(root, location) {
    const url = new URL(location);
    url.searchParams.set('_', String(Date.now()));
    const response = await root.fetch(url.href, { cache: 'no-store', headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error(`无法读取新版信息（${response.status}）`);
    const manifest = await response.json();
    if (!manifest?.version) throw new Error('新版信息里没有版本号');
    return String(manifest.version);
}

async function updateInstallation(root, installation) {
    const response = await root.fetch('/api/extensions/update', {
        method: 'POST',
        headers: await requestHeaders(),
        body: JSON.stringify(installation),
    });
    if (!response.ok) {
        const detail = String(await response.text()).trim();
        throw new Error(detail || `更新失败（${response.status}）`);
    }
    return await response.json();
}

function markReady(root, version) {
    root.__YUYUAN_EXTENSION_UPDATED_VERSION__ = version;
    const badge = root.document.getElementById('yuyuan-extension-update-ready');
    if (badge) badge.hidden = false;
    return { updateAvailable: false, reloadRequired: true, latestVersion: version };
}

async function runCheck({ root, currentVersion }) {
    const localUrl = new URL('../../manifest.json', import.meta.url);
    const installed = await readVersion(root, localUrl);
    if (compareVersions(installed, currentVersion) > 0) return markReady(root, installed);

    const latestVersion = await readVersion(root, REMOTE_MANIFEST_URL);
    if (compareVersions(latestVersion, currentVersion) <= 0) return { updateAvailable: false, latestVersion };

    // Update just this extension via the host. A 200 or an "already current"
    // result alone does not prove that reloading will load the new files.
    await updateInstallation(root, await findInstallation(root));
    const version = await readVersion(root, localUrl);
    if (compareVersions(version, currentVersion) <= 0) throw new Error('本地扩展版本尚未更新');
    return markReady(root, version);
}

export async function checkForUpdates(options) {
    const { root, currentVersion, notify, manual = false } = options;
    const ready = root.__YUYUAN_EXTENSION_UPDATED_VERSION__;
    if (!activeCheck) {
        activeCheck = (ready && compareVersions(ready, currentVersion) > 0
            ? Promise.resolve(markReady(root, ready)) : runCheck(options))
            .catch(error => {
                console.warn('[yuyuan-extension] update check failed', error);
                return { updateAvailable: false, error };
            })
            .finally(() => { activeCheck = null; });
    }
    const result = await activeCheck;
    if (manual) {
        if (result.error) notify?.(`检查更新失败：${result.error.message}`, 'error');
        else notify?.(result.reloadRequired ? '有更新，刷新页面即可生效' : '已是最新版', 'success');
    }
    return result;
}

export function scheduleUpdateCheck(options) {
    const root = options.root;
    if (root.__YUYUAN_UPDATE_CHECK_SCHEDULED__) return;
    root.__YUYUAN_UPDATE_CHECK_SCHEDULED__ = true;
    [1200, 12000, 45000].forEach(delay => {
        root.setTimeout(async () => {
            if (root.__YUYUAN_UPDATE_CHECK_DONE__) return;
            const result = await checkForUpdates({ ...options, manual: false });
            if (!result?.error) root.__YUYUAN_UPDATE_CHECK_DONE__ = true;
        }, delay);
    });
}
