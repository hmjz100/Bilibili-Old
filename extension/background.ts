import { getCookie } from "./utils/cookie";
import { swFetchHeader } from "./utils/escape-header";
import { updateSessionRules } from "./utils/session-rule";

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (sender.tab && typeof message === "object") {
        switch (message.$type) {
            case 'fetch': {
                const [rule, id] = swFetchHeader(message.data.input, message.data.init?.headers, message.data.responseHeaders);
                if (Array.isArray(message.data.init?.body)) {
                    // 数组还原为二进制数据
                    message.data.init.body = new Uint8Array(message.data.init.body);
                }
                chrome.declarativeNetRequest.updateSessionRules({ addRules: [rule] })
                    .then(() => fetch(message.data.input, message.data.init))
                    .then(async d => {
                        return {
                            status: d.status,
                            statusText: d.statusText,
                            header: [...d.headers],
                            url: d.url,
                            redirected: d.redirected,
                            type: d.type,
                            data: Array.from(new Uint8Array(await d.arrayBuffer())) // JSON-serializable
                        };
                    })
                    .then(data => sendResponse({ data }))
                    .catch(err => sendResponse({ err: err.toString() }))
                    .finally(() => chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [id] }));
                return true;
            }
            case 'cookie': {
                getCookie(message.data)
                    .then(data => sendResponse({ data }))
                    .catch(err => sendResponse({ err: err.toString() }))
                return true;
            }
            case 'getSessionValue': {
                // 会话存储只能由扩展页面/后台访问，内容脚本通过这里代理
                const key = message.data?.key;
                const def = message.data?.def;
                // 部分浏览器没有 storage.session，或会话存储配额不足，回退到 local（缓存条目自带过期时间）
                const session = (<any>chrome.storage).session as chrome.storage.StorageArea | undefined;
                const read = (area: chrome.storage.StorageArea) => area.get(key)
                    .then(d => Reflect.has(d, key) ? { found: true, value: d[key] } : { found: false, value: def })
                    .catch(() => ({ found: false, value: def }));
                (session ? read(session) : Promise.resolve({ found: false, value: def }))
                    .then(d => d.found ? d : read(chrome.storage.local))
                    .then(d => sendResponse({ data: d.value }))
                    .catch(err => sendResponse({ err: err.toString() }));
                return true;
            }
            case 'setSessionValue': {
                const key = message.data?.key;
                if (typeof key !== 'string') {
                    sendResponse({ data: null });
                    return true;
                }
                const obj = { [key]: message.data?.value };
                const session = (<any>chrome.storage).session as chrome.storage.StorageArea | undefined;
                const writeLocal = () => {
                    // 会话存储写入失败（如配额不足）时清掉旧值再落 local，避免读取时命中旧数据
                    session?.remove(key).catch(() => { });
                    return chrome.storage.local.set(obj);
                };
                (session ? session.set(obj).catch(writeLocal) : writeLocal())
                    .then(() => sendResponse({ data: null }))
                    .catch(err => sendResponse({ err: err.toString() }));
                return true;
            }
            case 'executeScript': {
                chrome.scripting.executeScript(Object.assign(message.data, {
                    target: {
                        tabId: sender.tab.id,
                        frameIds: [sender.frameId]
                    }
                }))
                    .then(data => sendResponse({ data }))
                    .catch(err => sendResponse({ err: err.toString() }));
                return true;
            }
            case 'insertCSS': {
                chrome.scripting.insertCSS(Object.assign(message.data, {
                    target: {
                        tabId: sender.tab.id,
                        frameIds: [sender.frameId]
                    }
                }))
                    .then(data => sendResponse({ data }))
                    .catch(err => sendResponse({ err: err.toString() }));
                return true;
            }
            case "updateRulesetOptions": { // 更新静态规则
                chrome.declarativeNetRequest.updateEnabledRulesets(message.data)
                    .then(data => sendResponse({ data }))
                    .catch(err => sendResponse({ err: err.toString() }));
                return true;
            }
            case "updateSessionRules": { // 更新会话规则 data不存在表示移除对应标签页的规则
                updateSessionRules(sender.tab.id!, message.data, message.tab)
                    .then(data => sendResponse({ data }))
                    .catch(err => sendResponse({ err: err.toString() }));
                return true;
            }
            case 'removeSessionRules': {
                chrome.declarativeNetRequest.updateSessionRules({
                    removeRuleIds: message.data
                })
                break;
            }
            default:
                break;
        }
    }
});