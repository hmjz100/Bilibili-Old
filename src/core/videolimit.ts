import { apiBiliplusPlayurl } from "../io/api-biliplus-playurl";
import { ApiGlobalOgvPlayurl } from "../io/api-global-ogv-playurl";
import { apiPlayurl, IPlayurlDash } from "../io/api-playurl";
import { fnval, fnval_pgc } from "../io/fnval";
import { uid } from "../utils/conf/uid";
import { debug } from "../utils/debug";
import { objUrl, urlObj } from "../utils/format/url";
import { xhrHook, XMLHttpRequestOpenParams } from "../utils/hook/xhr";
import { BLOD } from "./bilibili-old";
import { networkMock } from "./network-mock";
import { toast, Toast } from "./toast";
import { user } from "./user";

export const UPOS = {
	"[阿里] ali": "upos-sz-mirrorali.bilivideo.com",
	"[阿里] alib": "upos-sz-mirroralib.bilivideo.com",
	"[阿里] alio1": "upos-sz-mirroralio1.bilivideo.com",
	"[腾讯] cos": "upos-sz-mirrorcos.bilivideo.com",
	"[腾讯] cosb": "upos-sz-mirrorcosb.bilivideo.com",
	"[腾讯] coso1": "upos-sz-mirrorcoso1.bilivideo.com",
	"[腾讯] bos": "upos-sz-mirrorbos.bilivideo.com",
	"[华为] hw": "upos-sz-mirrorhw.bilivideo.com",
	"[华为] hwb": "upos-sz-mirrorhwb.bilivideo.com",
	"[华为] hwo1": "upos-sz-mirrorhwo1.bilivideo.com",
	"[华为] 08c": "upos-sz-mirror08c.bilivideo.com",
	"[华为] 08h": "upos-sz-mirror08h.bilivideo.com",
	"[华为] 08ct": "upos-sz-mirror08ct.bilivideo.com",
	"[华为] tf_hw": "upos-tf-all-hw.bilivideo.com",
	"[腾讯] tf_tx": "upos-tf-all-tx.bilivideo.com",
	"[海外] akamai": "upos-hz-mirrorakam.akamaized.net",
	"[海外] hk_bcache": "cn-hk-eq-bcache-01.bilivideo.com",
	"[海外][阿里] aliov": "upos-sz-mirroraliov.bilivideo.com",
	"[海外][腾讯] cosov": "upos-sz-mirrorcosov.bilivideo.com",
	"[海外][华为] hwov": "upos-sz-mirrorhwov.bilivideo.com",
};

/** UPOS 服务器条目：服务器地址与服务商标签 */
export interface UposServer {
	/** 服务器地址（主机名，不含协议与路径） */
	host: string;
	/** 服务商名称标签（仅按 upos-sz-mirror[xx] 硬编码匹配；空字符串表示没有标签） */
	provider: string;
}

/** 测速结果 */
export interface UposSpeedResult {
	/** 测速状态 */
	status: 'testing' | 'ok' | 'error';
	/** 首字节/请求耗时 /ms */
	time?: number;
	/** 下载速度 /(KB/s) */
	speed?: number;
	/** 已接收字节数 */
	size?: number;
	/** 失败原因 */
	error?: string;
}

/** 新服务器列表地址：优先走镜像，失败后回退 GitHub 原始地址 */
export const UPOS_SERVER_URLS = [
	'https://v6.gh-proxy.org/https://github.com/Kanda-Akihito-Kun/ccb/raw/main/data/cdn.json',
	'https://github.com/Kanda-Akihito-Kun/ccb/raw/main/data/cdn.json',
];

/** 获取服务器列表超时 /ms */
const UPOS_LIST_TIMEOUT = 10 * 1000;
/** 服务器列表初始化失败后的重试间隔 /ms */
const UPOS_LIST_RETRY = 5 * 60 * 1000;
/** UPOS 测速超时 /ms */
const UPOS_TEST_TIMEOUT = 8 * 1000;
/** UPOS 测速最多读取的字节数 */
const UPOS_TEST_BYTES = 256 * 1024;
/** 不替换 */
export const UPOS_NONE = '不替换';
/** 备用（从视频地址）：使用各媒体条目自带的 backupUrl/backup_url 地址 */
export const UPOS_BACKUP = '备用（从视频地址）';
/** 测速（从当前列表）：用当前 UPOS 服务器列表中的 host + 每个媒体对象的标准路径测速并选最优 */
export const UPOS_LIST_SPEED = '测速（从当前列表）';
/** 智能（从视频地址）：从当前 playurl 提取优质 bilivideo.com（非 mcdn）host 测速并回填 */
export const UPOS_SMART = '智能（从视频地址）';

/** 是否为备用（从视频地址）模式 */
export function uposIsBackupMode(value: string | undefined) {
	return value === UPOS_BACKUP;
}

/** 是否为智能（从视频地址）模式 */
export function uposIsSmartMode(value: string | undefined) {
	return value === UPOS_SMART;
}

/**
 * `upos-sz-mirror[xx]` 中 `xx` 与服务商名称的硬编码映射。  
 * 仅用于显示服务商标签，未收录的 xx 不显示标签。
 */
const UPOS_PROVIDER_CODES: Record<string, string> = {
	ali: '阿里', alib: '阿里', alio1: '阿里', alibstar1: '阿里', aliov: '阿里',
	cos: '腾讯', cosb: '腾讯', coso1: '腾讯', cosbstar: '腾讯', cosdisp: '腾讯', cosov: '腾讯',
	bos: '百度', bd: '百度', bdb: '百度',
	hw: '华为', hwb: '华为', hwo1: '华为', hwdisp: '华为', hwov: '华为',
	'08c': '华为', '08h': '华为', '08ct': '华为', '08disp': '华为',
	cf1ov: 'Cloudflare', awsov: 'AWS', ctos: '天翼云',
};

/**
 * 读取服务器的服务商标签：只有 `upos-sz-mirror[xx].bilivideo.com` 形式的地址才打标签，  
 * 按硬编码表把 xx 映射为服务商名称；不是该形式或 xx 未收录时返回空字符串（不显示标签）。
 */
export function uposProviderName(host: string) {
	host = uposExtractHost(host);
	const match = host.match(/^upos-sz-mirror([a-z0-9]+)\.bilivideo\.com$/i);
	if (!match) return '';
	return UPOS_PROVIDER_CODES[match[1].toLowerCase()] || '';
}

/** 是否属于深圳（upos-sz-）源 */
export function uposIsShenzhenHost(host: string) {
	return uposExtractHost(host).startsWith('upos-sz-');
}

/** 内置服务器列表：保留项目中已收集的全部 UPOS 服务器，标签按主机名计算 */
export const UPOS_BUILTIN_SERVERS: UposServer[] = Object.keys(UPOS).map(key => {
	const host = UPOS[<keyof typeof UPOS>key];
	return { host, provider: uposProviderName(host) };
});

/**
 * 提取并校验服务器地址：只保留主机名（不含协议、路径、查询串）。  
 * @returns 合法主机名（小写），无效时为空字符串
 */
export function uposExtractHost(input: unknown) {
	if (input && typeof input === 'object' && typeof (<any>input).host === 'string') {
		input = (<any>input).host;
	}
	if (typeof input !== 'string') return '';
	let host = input.trim();
	if (!host) return '';
	try {
		if (/^[a-z][a-z0-9+.-]*:\/\//i.test(host)) host = new URL(host).host;
		host = host.split(/[\/?#]/)[0];
		if (host.includes('@')) host = host.split('@').pop() || '';
		const url = new URL(`https://${host}`);
		if (!url.hostname || !url.hostname.includes('.')) return '';
		if (!/^[a-z0-9.-]+$/i.test(url.hostname)) return '';
		return url.host.toLowerCase();
	} catch {
		return '';
	}
}

/**
 * 将设置中保存的 UPOS 值解析为服务器地址。  
 * 只接受当前选项的字符串值（不替换/列表测速/智能/备用返回空）或服务器 host。
 */
export function uposResolveHost(value: string | undefined) {
	if (!value || value === UPOS_NONE || uposIsBackupMode(value) || uposIsSmartMode(value) || value === UPOS_LIST_SPEED) return '';
	return uposExtractHost(value);
}

/** 去重合并服务器列表（保留已有顺序，追加深圳 upos-sz- 新服务器） */
function uposMergeServers(current: UposServer[], fetched: UposServer[]) {
	const result = current.slice();
	const seen = new Set(result.map(d => d.host));
	for (const item of fetched) {
		const host = uposExtractHost(item.host);
		if (!host || seen.has(host) || !uposIsShenzhenHost(host)) continue;
		seen.add(host);
		result.push({ host, provider: uposProviderName(host) });
	}
	return result;
}

/**
 * 读取服务器列表：内置服务器始终保留并排在最前，随后是 cdn.json 合并进来的服务器。  
 * 只保留深圳（upos-sz-）来源的额外服务器；服务商标签由主机名实时计算。
 */
export function uposGetServers(): UposServer[] {
	const list = UPOS_BUILTIN_SERVERS.map(d => ({ ...d }));
	const seen = new Set(list.map(d => d.host));
	const saved = user.userStatus?.uposReplace?.servers;
	if (Array.isArray(saved)) {
		for (const item of saved) {
			const host = uposExtractHost(item);
			if (!host || seen.has(host) || !uposIsShenzhenHost(host)) continue;
			seen.add(host);
			list.push({ host, provider: uposProviderName(host) });
		}
	}
	return list;
}

/** 保存从 cdn.json 深圳列表合并进来的服务器（内置服务器始终由代码提供，无需重复存储） */
export function uposSetServers(servers: UposServer[]) {
	const status = user.userStatus?.uposReplace;
	if (!status) return;
	const builtin = new Set(UPOS_BUILTIN_SERVERS.map(d => d.host));
	const seen = new Set(builtin);
	const result: { host: string }[] = [];
	for (const item of servers) {
		const host = uposExtractHost(item);
		if (!host || seen.has(host) || !uposIsShenzhenHost(host)) continue;
		seen.add(host);
		result.push({ host });
	}
	status.servers = result;
}

/** 泰区默认 host（对应原内置 [阿里] ali） */
const UPOS_DEFAULT_TH_HOST = 'upos-sz-mirrorali.bilivideo.com';

/**
 * 校验并规范化 UPOS 场景设置：只接受当前有效选项值，不兼容旧值。  
 * 有效值：泰区仅接受当前服务器列表中的 host；其他场景接受 不替换/测速（从当前列表）/智能（从视频地址）/备用（从视频地址）或当前列表 host。  
 * 对不上当前选项的旧存档值一律重置为默认值（泰区默认阿里 host，其余默认不替换）。
 * @returns 是否有设置项被重置
 */
export function uposNormalizeSettings() {
	const status = user.userStatus?.uposReplace;
	if (!status) return false;
	const hosts = new Set(uposGetServers().map(d => d.host));
	const defaultTh = hosts.has(UPOS_DEFAULT_TH_HOST) ? UPOS_DEFAULT_TH_HOST : (hosts.values().next().value || '');
	const defaults: Record<'th' | 'gat' | 'nor' | 'download', string> = {
		th: defaultTh,
		gat: UPOS_NONE,
		nor: UPOS_NONE,
		download: UPOS_NONE,
	};
	let changed = false;
	for (const key of ['th', 'gat', 'nor', 'download'] as const) {
		const value = status[key];
		const valid = key === 'th'
			? hosts.has(value)
			: value === UPOS_NONE || value === UPOS_LIST_SPEED || value === UPOS_SMART || value === UPOS_BACKUP || hosts.has(value);
		if (!valid && status[key] !== defaults[key]) {
			status[key] = defaults[key];
			changed = true;
		}
	}
	return changed;
}

/** 解析 cdn.json 数据：只读取【深圳】列表，且只保留 upos-sz- 源（其他地区的源全部舍弃） */
export function parseUposServerList(data: unknown): UposServer[] {
	const result: UposServer[] = [];
	if (!data || typeof data !== 'object' || Array.isArray(data)) return result;
	const hosts = (<Record<string, unknown>>data)['深圳'];
	if (!Array.isArray(hosts)) return result;
	const seen = new Set<string>();
	for (const item of hosts) {
		const host = uposExtractHost(item);
		if (!host || seen.has(host) || !uposIsShenzhenHost(host)) continue;
		seen.add(host);
		result.push({ host, provider: uposProviderName(host) });
	}
	return result;
}

function uposWithTimeout<T>(promise: Promise<T>, timeout: number, message: string) {
	return new Promise<T>((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error(message)), timeout);
		promise.then(
			d => { clearTimeout(timer); resolve(d); },
			e => { clearTimeout(timer); reject(e); }
		);
	});
}

/** 获取新服务器数据：按 {@link UPOS_SERVER_URLS} 顺序尝试，全部失败时抛出异常 */
export async function uposFetchServers() {
	let lastError: unknown;
	for (const url of UPOS_SERVER_URLS) {
		try {
			const data = await uposWithTimeout(
				GM.fetch(url, { method: 'GET', headers: { 'cache-control': 'no-cache' } }, false)
					.then(res => {
						if (!res.ok) throw new Error(`HTTP ${res.status}`);
						return res.json();
					}),
				UPOS_LIST_TIMEOUT, '获取服务器列表超时'
			);
			const servers = parseUposServerList(data);
			if (!servers.length) throw new Error('服务器列表为空');
			return servers;
		} catch (e) {
			lastError = e;
			debug.warn('UPOS：获取服务器列表失败，尝试下一个地址', url, e);
		}
	}
	throw lastError || new Error('获取服务器列表失败');
}

/** 正在进行首次服务器列表初始化 */
let uposInitPromise: Promise<void> | undefined;
/** 上次初始化失败的时间戳 */
let uposInitFailedAt = 0;

/**
 * 首次使用或服务器列表未加载时，拉取 cdn.json 并合并到服务器列表（去重）。  
 * 请求失败时保留内置列表并正常降级，稍后重试。
 */
export function uposEnsureServers() {
	if (uposInitPromise) return uposInitPromise;
	const status = user.userStatus?.uposReplace;
	if (!status) return Promise.resolve();
	if (status.serversInitialized && uposGetServers().length) return Promise.resolve();
	if (Date.now() - uposInitFailedAt < UPOS_LIST_RETRY) return Promise.resolve();
	uposInitPromise = (async () => {
		try {
			const fetched = await uposFetchServers();
			const current = uposGetServers();
			const merged = uposMergeServers(current, fetched);
			uposSetServers(merged);
			status.serversInitialized = true;
			status.serversUpdatedAt = Date.now();
			debug('UPOS：已获取服务器列表', merged.length - current.length, '个新增');
		} catch (e) {
			uposInitFailedAt = Date.now();
			debug.error('UPOS：获取服务器列表失败，本次使用内置列表', e);
		} finally {
			uposInitPromise = undefined;
		}
	})();
	return uposInitPromise;
}

/**
 * 手动获取新服务器并追加到现有列表（保留已有顺序，去重）。  
 * @returns 新增数量与当前总数
 */
export async function uposRefreshServers() {
	const fetched = await uposFetchServers();
	const current = uposGetServers();
	const merged = uposMergeServers(current, fetched);
	uposSetServers(merged);
	const status = user.userStatus?.uposReplace;
	if (status) {
		status.serversInitialized = true;
		status.serversUpdatedAt = Date.now();
	}
	return { added: merged.length - current.length, total: merged.length };
}

/** 最近一次 playurl 响应中提取的视频地址，用于 UPOS 测速 */
let uposSampleUrl = '';

/** 从 playurl 数据中寻找一个可用于测速的视频地址 */
function uposFindVideoURL(data: any): string {
	const fromEntry = (entry: any): string => {
		if (!entry || typeof entry !== 'object') return '';
		const candidates = [entry.baseUrl, entry.base_url, ...(Array.isArray(entry.backupUrl) ? entry.backupUrl : []), ...(Array.isArray(entry.backup_url) ? entry.backup_url : []), entry.url];
		const urls = candidates.filter((d: any) => typeof d === 'string' && /^https?:\/\//i.test(d)) as string[];
		// 优先选择可直接替换主机的普通 CDN 地址（无端口、路径以 /upgcxcode/ 开头）；
		// 带端口的 mcdn/PCDN 地址路径不同，替换主机后会无法访问。
		const portable = urls.find(d => {
			try {
				const url = new URL(d);
				return !url.port && url.pathname.startsWith('/upgcxcode/');
			} catch {
				return false;
			}
		});
		return portable || urls[0] || '';
	};
	const walk = (node: any, depth: number): string => {
		if (!node || typeof node !== 'object' || depth > 5) return '';
		if (Array.isArray(node)) {
			for (const d of node) {
				const url = fromEntry(d) || walk(d, depth + 1);
				if (url) return url;
			}
			return '';
		}
		const dash = node.dash;
		if (dash && typeof dash === 'object') {
			const url = fromEntry(dash.video?.[0]) || fromEntry(dash.audio?.[0]);
			if (url) return url;
		}
		const self = fromEntry(node);
		if (self) return self;
		if (Array.isArray(node.durl)) {
			for (const d of node.durl) {
				const url = fromEntry(d);
				if (url) return url;
			}
		}
		for (const key of Object.keys(node)) {
			if (key === 'dash' || key === 'durl') continue;
			const url = walk(node[key], depth + 1);
			if (url) return url;
		}
		return '';
	};
	return walk(data, 0);
}

/** 记录最近一次 playurl 响应中的视频地址（供测速使用） */
function captureUposSample(text: string) {
	if (!text) return;
	try {
		const url = uposFindVideoURL(JSON.parse(text));
		if (url) uposSampleUrl = url;
	} catch { }
}

/** 取用于测速的视频地址：优先最近一次 playurl 响应，其次页面上的 __playinfo__ */
function uposGetSampleURL() {
	if (uposSampleUrl) return uposSampleUrl;
	try {
		const playinfo = (<any>window).__playinfo__;
		if (playinfo) {
			const url = uposFindVideoURL(playinfo);
			if (url) {
				uposSampleUrl = url;
				return url;
			}
		}
	} catch { }
	return '';
}

/** 把测速地址的主机替换为待测服务器 */
function uposReplaceHost(sample: string, host: string) {
	try {
		const url = new URL(sample, location.href);
		url.protocol = 'https:';
		// 清掉原地址可能带有的端口，再替换主机名
		url.port = '';
		url.hostname = host;
		return url.toString();
	} catch {
		return '';
	}
}

/** 测速结果（内存缓存，按服务器地址索引） */
const uposSpeedResults = new Map<string, UposSpeedResult>();

/** 读取某台服务器最近一次测速结果 */
export function uposGetSpeedResult(host: string) {
	return uposSpeedResults.get(host);
}

interface UposMeasureOptions {
	/** 最多读取的字节数，默认 {@link UPOS_TEST_BYTES} */
	bytes?: number;
	/** 超时时间 /ms，默认 {@link UPOS_TEST_TIMEOUT} */
	timeout?: number;
	/** 页面 fetch 失败时是否回退 GM 请求，默认 true */
	allowGM?: boolean;
}

/** 测量一个媒体地址：请求一段数据，计算首字节耗时与下载速度 */
async function uposMeasureURL(testUrl: string, options?: UposMeasureOptions): Promise<UposSpeedResult> {
	const result: UposSpeedResult = { status: 'testing' };
	const bytes = options?.bytes ?? UPOS_TEST_BYTES;
	const timeout = options?.timeout ?? UPOS_TEST_TIMEOUT;
	const allowGM = options?.allowGM !== false;
	const controller = typeof AbortController === 'function' ? new AbortController() : undefined;
	const timer = setTimeout(() => controller?.abort(), timeout);
	const range = `bytes=0-${bytes - 1}`;
	const start = performance.now();
	try {
		let response: Response | undefined;
		try {
			response = await fetch(testUrl, {
				method: 'GET',
				headers: { Range: range },
				signal: controller?.signal,
				cache: 'no-store',
				credentials: 'omit'
			});
		} catch (e) {
			if (controller?.signal.aborted) throw e;
		}
		if (allowGM && (!response || !response.ok)) {
			// 页面 fetch 可能被跨域策略拦截或 CDN 拒绝页面来源：退回 GM 请求再试一次
			const failed = response;
			try { await failed?.body?.cancel(); } catch { }
			const fallback = await uposWithTimeout(
				GM.fetch(testUrl, { method: 'GET', headers: { Range: range }, cache: 'no-store', credentials: 'omit' }, false),
				timeout, '测速超时'
			);
			if (fallback.ok || !failed) response = fallback;
		}
		if (!response) throw new Error('测速失败');
		if (!response.ok) throw new Error(`HTTP ${response.status}`);
		const ttfb = performance.now() - start;
		let received = 0;
		if (response.body) {
			const reader = response.body.getReader();
			while (received < bytes) {
				const { done, value } = await reader.read();
				if (done) break;
				received += value ? value.byteLength : 0;
			}
			try { await reader.cancel(); } catch { }
		} else {
			received = (await response.arrayBuffer()).byteLength;
		}
		const elapsed = performance.now() - start;
		result.status = 'ok';
		result.time = Math.round(ttfb);
		result.size = received;
		if (received > 0 && elapsed > 0) result.speed = received / 1024 / (elapsed / 1000);
	} catch (e) {
		const aborted = e && typeof e === 'object' && (<any>e).name === 'AbortError';
		result.status = 'error';
		result.error = aborted ? '测速超时' : (e instanceof Error ? e.message : String(e));
	} finally {
		clearTimeout(timer);
	}
	return result;
}

/**
 * 对服务器测速：通过当前视频的一个真实媒体地址，替换主机后请求 256KB 数据，  
 * 计算首字节耗时与下载速度。没有可用视频源时退化为仅测试服务器连通性/延迟。  
 * 结果按服务器地址缓存在内存中。
 */
export async function uposTestSpeed(host: string): Promise<UposSpeedResult> {
	host = uposExtractHost(host);
	const result: UposSpeedResult = { status: 'testing' };
	if (!host) {
		result.status = 'error';
		result.error = '无效的服务器地址';
		return result;
	}
	uposSpeedResults.set(host, result);
	const sample = uposGetSampleURL();
	const testUrl = sample ? uposReplaceHost(sample, host) : '';
	if (testUrl) {
		Object.assign(result, await uposMeasureURL(testUrl));
	} else {
		// 没有可用的视频地址：仅测试服务器根地址的延迟
		const controller = typeof AbortController === 'function' ? new AbortController() : undefined;
		const timer = setTimeout(() => controller?.abort(), UPOS_TEST_TIMEOUT);
		const start = performance.now();
		try {
			await fetch(`https://${host}/`, { method: 'GET', mode: 'no-cors', cache: 'no-store', signal: controller?.signal });
			result.status = 'ok';
			result.time = Math.round(performance.now() - start);
		} catch (e) {
			const aborted = e && typeof e === 'object' && (<any>e).name === 'AbortError';
			result.status = 'error';
			result.error = aborted ? '测速超时' : (e instanceof Error ? e.message : String(e));
		} finally {
			clearTimeout(timer);
		}
	}
	return result;
}

/**
 * 备用模式：遍历 playurl 数据，对所有带 backupUrl/backup_url 的媒体条目，  
 * 把主地址（baseUrl/base_url/url）与备用地址都换成 backupurl 里的地址：  
 * 主地址取 backupurl 的第一个，备用列表保留完整的 backupurl 列表；没有 backupurl 的条目保持不变。  
 * @returns 是否至少处理了一个带 backupurl 的条目
 */
export function uposApplyBackupUrls(data: any) {
	let found = false;
	const seen = new Set<any>();
	const visit = (node: any, depth: number) => {
		if (!node || typeof node !== 'object' || depth > 20 || seen.has(node)) return;
		seen.add(node);
		if (Array.isArray(node)) {
			node.forEach(d => visit(d, depth + 1));
			return;
		}
		const camel = Array.isArray(node.backupUrl) ? node.backupUrl : undefined;
		const snake = Array.isArray(node.backup_url) ? node.backup_url : undefined;
		const rawBackups = (camel && camel.length ? camel : snake) || [];
		const backups = rawBackups.filter((d: any) => typeof d === 'string' && /^https?:\/\//i.test(d)) as string[];
		if (backups.length) {
			found = true;
			const primary = backups[0];
			for (const key of ['baseUrl', 'base_url', 'url']) {
				if (typeof node[key] === 'string') node[key] = primary;
			}
			// 主备都来自 backupurl：主地址取第一个备用地址，备用列表保留完整列表
			for (const key of ['backupUrl', 'backup_url']) {
				if (Array.isArray(node[key])) node[key] = backups.slice();
			}
		}
		for (const key of Object.keys(node)) {
			if (key === 'backupUrl' || key === 'backup_url') continue;
			visit(node[key], depth + 1);
		}
	};
	visit(data, 0);
	return found;
}

/** 智能（从视频地址）模式的 CDN 类型：优质 > 标准（mcdn > mountaintoys） > 非标（mcdn > mountaintoys） */
enum UposSmartTier {
	/** 优质：bilivideo.com（非 mcdn）+ /upgcxcode/ */
	Premium = 0,
	/** 标准：/upgcxcode/ 路径；子项 mcdn 优先 */
	StandardMcdn = 1,
	/** 标准：/upgcxcode/ 路径；子项 mountaintoys 等非 mcdn 主机 */
	Standard = 2,
	/** 非标：非 /upgcxcode/ 路径（如 /v1/resource/upgcxcode/）；子项 mcdn 优先 */
	NonStandardMcdn = 3,
	/** 非标：非 /upgcxcode/ 路径；子项 mountaintoys 等非 mcdn 主机 */
	NonStandard = 4,
}

interface UposSmartURL {
	/** 规范化后的绝对 URL */
	url: string;
	/** host（可能带端口，如 mcdn 的 :8082） */
	host: string;
	/** 不带端口的主机名（小写） */
	hostname: string;
	/** /upgcxcode/ 开头的标准路径 */
	standard: boolean;
	tier: UposSmartTier;
}

interface UposSmartObject {
	/** 原始媒体对象（dash 视频/音频轨或 durl 分段） */
	object: any;
	/** 对象字段中提取到的全部原始 URL */
	infos: UposSmartURL[];
	/** 该对象的标准 /upgcxcode/ 路径模板 */
	template: string;
}

/** 是否为 mcdn 域名（实际返回中有 *.mcdn.bilivideo.cn 等子域） */
function uposIsMcdnHostname(hostname: string) {
	const host = hostname.toLowerCase();
	return host === 'mcdn.bilivideo.cn' || host.endsWith('.mcdn.bilivideo.cn')
		|| host === 'mcdn.bilivideo.com' || host.endsWith('.mcdn.bilivideo.com')
		|| host.startsWith('mcdn.') || host.includes('.mcdn.');
}

/** 是否为 bilivideo.com 系主机（不含 mcdn） */
function uposIsBilivideoHostname(hostname: string) {
	const host = hostname.toLowerCase();
	return host === 'bilivideo.com' || host.endsWith('.bilivideo.com');
}

/** 解析单个 URL 并分类 */
function uposParseSmartURL(value: unknown): UposSmartURL | undefined {
	if (typeof value !== 'string') return undefined;
	let raw = value.trim();
	if (!raw) return undefined;
	if (raw.startsWith('//')) raw = 'https:' + raw;
	if (!/^https?:\/\//i.test(raw)) return undefined;
	try {
		const parsed = new URL(raw, 'https://www.bilibili.com/');
		// 标准化 URL：按参数名排序 query，标准形式作为后续提取/模板/输出的统一地址
		parsed.searchParams.sort();
		const host = parsed.host.toLowerCase();
		const hostname = parsed.hostname.toLowerCase();
		const standard = parsed.pathname.startsWith('/upgcxcode/');
		const mcdn = uposIsMcdnHostname(hostname);
		const bilivideo = uposIsBilivideoHostname(hostname);
		let tier: UposSmartTier;
		if (standard && bilivideo && !mcdn) tier = UposSmartTier.Premium;
		else if (standard) tier = mcdn ? UposSmartTier.StandardMcdn : UposSmartTier.Standard;
		else tier = mcdn ? UposSmartTier.NonStandardMcdn : UposSmartTier.NonStandard;
		return { url: parsed.href, host, hostname, standard, tier };
	} catch {
		return undefined;
	}
}

/** 从一个对象中按固定字段顺序收集 URL */
function uposCollectObjectURLs(object: any) {
	const infos: UposSmartURL[] = [];
	const seen = new Set<string>();
	for (const key of ['baseUrl', 'base_url', 'url', 'backupUrl', 'backup_url']) {
		const value = object[key];
		const list = typeof value === 'string' ? [value] : (Array.isArray(value) ? value : []);
		for (const item of list) {
			const info = uposParseSmartURL(item);
			if (!info || seen.has(info.url)) continue;
			seen.add(info.url);
			infos.push(info);
		}
	}
	return infos;
}

/** 收集 playurl 数据中的媒体对象与对应 host 信息 */
function uposCollectSmartObjects(data: any) {
	const result: UposSmartObject[] = [];
	const seen = new Set<any>();
	const visit = (node: any, depth: number) => {
		if (!node || typeof node !== 'object' || depth > 25 || seen.has(node)) return;
		seen.add(node);
		if (Array.isArray(node)) {
			node.forEach(d => visit(d, depth + 1));
			return;
		}
		const hasBase = typeof node.baseUrl === 'string' || typeof node.base_url === 'string';
		const hasBackup = Array.isArray(node.backupUrl) || Array.isArray(node.backup_url);
		const isDurl = typeof node.url === 'string' && (hasBackup || typeof node.order === 'number' || typeof node.size === 'number' || typeof node.length === 'number');
		if (hasBase || hasBackup || isDurl) {
			const infos = uposCollectObjectURLs(node);
			const template = infos.find(d => d.standard);
			if (infos.length && template) result.push({ object: node, infos, template: template.url });
		}
		for (const key of Object.keys(node)) {
			if (key === 'baseUrl' || key === 'base_url' || key === 'backupUrl' || key === 'backup_url' || key === 'url') continue;
			visit(node[key], depth + 1);
		}
	};
	visit(data, 0);
	return result;
}

/** 用 host 替换模板 URL 的 host（保留端口与 /upgcxcode/ 路径/查询参数） */
function uposBuildURLWithHost(template: string, host: string) {
	try {
		const parsedHost = new URL(`https://${host}`);
		const url = new URL(template, 'https://www.bilibili.com/');
		url.protocol = 'https:';
		url.hostname = parsedHost.hostname;
		url.port = parsedHost.port;
		return url.href;
	} catch {
		return '';
	}
}

/** 比较两个字符串数组是否完全相同 */
function uposStringArrayEqual(value: any, expected: string[]) {
	return Array.isArray(value) && value.length === expected.length && value.every((d, i) => d === expected[i]);
}

/**
 * 候选地址去重键：标准化 URL 后，同 host + 同 pathname 即为同一资源地址。  
 * B 站同一媒体地址的 baseUrl/backupUrl 可能只有签名、orderid、uparams 顺序等差异，按该键去重避免主备重复。
 */
function uposSmartCandidateKey(value: string) {
	try {
		const url = new URL(value, 'https://www.bilibili.com/');
		return `${url.host.toLowerCase()}${url.pathname}`;
	} catch {
		return value;
	}
}

/**
 * 合并两个同 host + 同 pathname 地址的 query 参数：  
 * 以 `primary` 为基准，把 `secondary` 中有而 `primary` 没有的参数补进来，不覆盖 `primary` 已有的参数值；  
 * 最后按参数名排序并返回标准 `.href`。
 */
function uposMergeURLParams(primary: string, secondary: string) {
	try {
		const base = new URL(primary, 'https://www.bilibili.com/');
		const other = new URL(secondary, 'https://www.bilibili.com/');
		for (const [key, value] of other.searchParams) {
			if (base.searchParams.has(key)) continue;
			base.searchParams.append(key, value);
		}
		base.searchParams.sort();
		return base.href;
	} catch {
		return primary;
	}
}

/** 智能模式的测速结果（仅在本次 playurl 优选内使用） */
export interface UposSmartSelectionInfo {
	/** 优质 bilivideo.com（非 mcdn）的 host 列表（已提取顺序） */
	premiumHosts: string[];
	/** 所有 mcdn host 列表（含标准与非标路径） */
	mcdnHosts: string[];
	/** 其他标准 /upgcxcode/ 的非 mcdn host 列表（mountaintoys 等） */
	standardHosts: string[];
	/** 是否对优质 host 执行了测速 */
	tested: boolean;
	/** 优质 host 的测速结果 */
	speed: Record<string, UposSpeedResult>;
}

/**
 * 智能（从视频地址）模式：从当前 playurl 数据中提取所有可用链接与 host，按 CDN 质量选择并测速回填。  
 * - 优先级：优质（bilivideo.com 非 mcdn + /upgcxcode/） > 标准（/upgcxcode/；子项 mcdn > mountaintoys 等） > 非标（非 /upgcxcode/ 路径；子项 mcdn > mountaintoys 等）。  
 * - 优质 host 数量超过 2 个时，先用标准 /upgcxcode/ 模板对优质 host 测速并按速度排序。  
 * - 每个对象生成候选地址：已测速的优质 host（速度降序）→ 其余优质 host → 标准 mcdn → 标准 mountaintoys/其他 → 非标 mcdn → 非标 mountaintoys/其他兜底；  
 *   baseUrl/base_url 取第一个，其余按顺序回填 backupUrl/backup_url；原本已是最优地址时不做无意义替换。  
 * @returns 是否有对象地址被实际修改
 */
export async function uposApplySmartSelection(data: any, info?: UposSmartSelectionInfo): Promise<boolean> {
	const objects = uposCollectSmartObjects(data);
	if (!objects.length) {
		if (info) {
			info.premiumHosts = [];
			info.mcdnHosts = [];
			info.standardHosts = [];
			info.tested = false;
			info.speed = {};
		}
		return false;
	}

	// 汇总全局 host：优质 bilivideo.com（非 mcdn）、标准 mcdn、标准其他（mountaintoys 等）
	const premiumHosts: string[] = [];
	const mcdnHosts: string[] = [];
	const standardMcdnHosts: string[] = [];
	const standardHosts: string[] = [];
	const premiumSeen = new Set<string>();
	const mcdnSeen = new Set<string>();
	const standardMcdnSeen = new Set<string>();
	const standardSeen = new Set<string>();
	let testTemplate = '';
	const addUniqueHost = (list: string[], seen: Set<string>, host: string) => {
		if (seen.has(host)) return;
		seen.add(host);
		list.push(host);
	};
	for (const item of objects) {
		for (const url of item.infos) {
			if (url.tier === UposSmartTier.Premium) {
				addUniqueHost(premiumHosts, premiumSeen, url.host);
				if (!testTemplate) testTemplate = url.url;
			} else if (url.tier === UposSmartTier.StandardMcdn) {
				addUniqueHost(mcdnHosts, mcdnSeen, url.host);
				addUniqueHost(standardMcdnHosts, standardMcdnSeen, url.host);
			} else if (url.tier === UposSmartTier.Standard) {
				addUniqueHost(standardHosts, standardSeen, url.host);
			} else if (url.tier === UposSmartTier.NonStandardMcdn) {
				addUniqueHost(mcdnHosts, mcdnSeen, url.host);
			}
		}
	}

	// 优质 host 超过两个时，用标准 /upgcxcode/ 模板替换 host 逐个测速
	const speedByHost = new Map<string, UposSpeedResult>();
	const tested = premiumHosts.length > 2 && Boolean(testTemplate);
	if (tested) {
		const results = await Promise.all(premiumHosts.map(async host => {
			const testURL = uposBuildURLWithHost(testTemplate, host);
			const result: UposSpeedResult = testURL
				? await uposMeasureURL(testURL)
				: { status: 'error', error: '无效的服务器地址' };
			return { host, result };
		}));
		for (const d of results) speedByHost.set(d.host, d.result);
		debug('UPOS 智能（从视频地址）已测速优质 host', results.length, '个');
	}

	// 测速成功的优质 host 按速度降序排前；未测/失败的优质 host 保持原顺序作为静态优先级兜底
	const premiumIndex = new Map(premiumHosts.map((host, index) => [host, index]));
	const orderedPremiumHosts = premiumHosts.slice().sort((a, b) => {
		const ra = speedByHost.get(a);
		const rb = speedByHost.get(b);
		const oka = !!ra && ra.status === 'ok';
		const okb = !!rb && rb.status === 'ok';
		if (oka !== okb) return oka ? -1 : 1;
		if (oka && ra && rb) {
			const sa = typeof ra.speed === 'number' ? ra.speed : -1;
			const sb = typeof rb.speed === 'number' ? rb.speed : -1;
			if (sa !== sb) return sb - sa;
			const ta = typeof ra.time === 'number' ? ra.time : Infinity;
			const tb = typeof rb.time === 'number' ? rb.time : Infinity;
			if (ta !== tb) return ta - tb;
		}
		return (premiumIndex.get(a) || 0) - (premiumIndex.get(b) || 0);
	});

	let changed = false;
	const selectionSummaries: any[] = [];
	for (const item of objects) {
		const obj = item.object;
		const standardByHost = new Map<string, UposSmartURL[]>();
		const nonStandardMcdnUrls: UposSmartURL[] = [];
		const nonStandardOtherUrls: UposSmartURL[] = [];
		for (const url of item.infos) {
			if (url.standard) {
				if (!standardByHost.has(url.host)) standardByHost.set(url.host, []);
				standardByHost.get(url.host)!.push(url);
			} else if (url.tier === UposSmartTier.NonStandardMcdn) {
				nonStandardMcdnUrls.push(url);
			} else {
				nonStandardOtherUrls.push(url);
			}
		}

		const candidates: string[] = [];
		const candidateIndex = new Map<string, number>();
		const addCandidate = (url: string) => {
			if (!url) return;
			const key = uposSmartCandidateKey(url);
			const existingIndex = candidateIndex.get(key);
			if (existingIndex === undefined) {
				candidateIndex.set(key, candidates.length);
				candidates.push(url);
				return;
			}
			// 同 host + 同 path 的参数变体：保留参数更多的那个，并把另一边缺失的参数补进来（不覆盖已有参数）
			try {
				const existingURL = new URL(candidates[existingIndex], 'https://www.bilibili.com/');
				const incomingURL = new URL(url, 'https://www.bilibili.com/');
				const existingCount = Array.from(existingURL.searchParams).length;
				const incomingCount = Array.from(incomingURL.searchParams).length;
				candidates[existingIndex] = incomingCount > existingCount
					? uposMergeURLParams(url, candidates[existingIndex])
					: uposMergeURLParams(candidates[existingIndex], url);
			} catch { }
		};
		/** 优质/标准 host：对象自身已有该 host 的标准 URL 时优先保留原地址，否则用模板换 host 生成 */
		const addStandardHost = (host: string) => {
			const originals = standardByHost.get(host);
			if (originals && originals.length) {
				originals.forEach(d => addCandidate(d.url));
				return;
			}
			const generated = uposBuildURLWithHost(item.template, host);
			if (generated) addCandidate(generated);
		};

		// 1. 优质 bilivideo.com（非 mcdn）：已测速的成功 host 按速度降序，其余按原顺序兜底
		orderedPremiumHosts.forEach(addStandardHost);
		// 2. 标准 /upgcxcode/：子项 mcdn 优先于 mountaintoys 等其他主机
		standardMcdnHosts.forEach(addStandardHost);
		standardHosts.forEach(addStandardHost);
		// 3. 非标兜底（如 /v1/resource/upgcxcode/）：子项同样是 mcdn 优先于 mountaintoys 等其他主机
		nonStandardMcdnUrls.forEach(d => addCandidate(d.url));
		nonStandardOtherUrls.forEach(d => addCandidate(d.url));
		if (!candidates.length) continue;

		const primary = candidates[0];
		const backups = candidates.slice(1);
		// 回填主地址：存在哪个字段就更新哪个字段
		for (const key of ['baseUrl', 'base_url', 'url']) {
			if (typeof obj[key] === 'string' && obj[key] !== primary) {
				obj[key] = primary;
				changed = true;
			}
		}
		// 回填备用地址：已有字段就更新；对象只有主地址没有备用字段时，按字段风格补上
		const hasCamelBase = typeof obj.baseUrl === 'string';
		const hasSnakeBase = typeof obj.base_url === 'string';
		const hasDurlUrl = typeof obj.url === 'string';
		if (Array.isArray(obj.backupUrl) || hasCamelBase) {
			if (!uposStringArrayEqual(obj.backupUrl, backups)) {
				obj.backupUrl = backups.slice();
				changed = true;
			}
		}
		if (Array.isArray(obj.backup_url) || hasSnakeBase || hasDurlUrl) {
			if (!uposStringArrayEqual(obj.backup_url, backups)) {
				obj.backup_url = backups.slice();
				changed = true;
			}
		}
		selectionSummaries.push({
			primary: typeof obj.baseUrl === 'string' ? obj.baseUrl : (typeof obj.base_url === 'string' ? obj.base_url : obj.url),
			backups: Array.isArray(obj.backupUrl) ? obj.backupUrl : (Array.isArray(obj.backup_url) ? obj.backup_url : []),
		});
	}

	console.log('[UPOS][智能（从视频地址）] 优质 host 测速排序：', orderedPremiumHosts.map((host, index) => ({
		rank: index + 1,
		host,
		result: speedByHost.get(host) || { status: 'untested' },
	})));
	console.log('[UPOS][智能（从视频地址）] 主备回填结果：', selectionSummaries);

	if (info) {
		info.premiumHosts = premiumHosts;
		info.mcdnHosts = mcdnHosts;
		info.standardHosts = standardHosts;
		info.tested = tested;
		info.speed = {};
		speedByHost.forEach((result, host) => { info.speed[host] = result; });
	}
	return changed;
}

/** 测速（从当前列表）模式的结果（仅供测试/调试） */
export interface UposListSpeedSelectionInfo {
	/** 参与测速的当前 UPOS 服务器列表 host */
	hosts: string[];
	/** 每个媒体对象的标准路径模板 */
	templates: string[];
	/** 每个媒体对象的测速结果：host -> 结果 */
	results: Record<string, UposSpeedResult>[];
	/** 每个媒体对象选中的最优 host（测速全部失败时为空字符串） */
	bestHosts: string[];
}

/** 测速（从当前列表）模式：每个 host 请求的字节数 */
const UPOS_LIST_SPEED_BYTES = 64 * 1024;
/** 测速（从当前列表）模式：单个 host 的超时 /ms */
const UPOS_LIST_SPEED_TIMEOUT = 2500;
/** 测速（从当前列表）模式：并发数 */
const UPOS_LIST_SPEED_CONCURRENCY = 24;

/**
 * 测速（从当前列表）模式：对每个画质/音频/分段媒体对象，取该对象的一个标准 `/upgcxcode/` 路径模板，  
 * 与当前 UPOS 服务器列表（`uposGetServers()`）里的每个 host 组合测速，选出该对象速度最好的 host。  
 * 将最优 host + 该对象标准路径回填到主地址（baseUrl/base_url/url）；备用地址保持原样。  
 * 测速全部失败或没有标准路径模板时保持对象原地址不变。  
 * @returns 是否有对象的主地址被实际修改
 */
export async function uposApplyListSpeedSelection(data: any, info?: UposListSpeedSelectionInfo): Promise<boolean> {
	const objects = uposCollectSmartObjects(data);
	const hosts = uposGetServers().map(d => uposExtractHost(d.host)).filter(Boolean);
	const resultsPerObject: Record<string, UposSpeedResult>[] = objects.map(() => ({}));
	const templates = objects.map(d => d.template);
	const bestHosts: string[] = objects.map(() => '');
	if (info) {
		info.hosts = hosts.slice();
		info.templates = templates.slice();
		info.results = resultsPerObject;
		info.bestHosts = bestHosts;
	}
	if (!objects.length || !hosts.length) return false;

	interface Task { objectIndex: number; host: string; testURL: string; }
	const tasks: Task[] = [];
	objects.forEach((item, objectIndex) => {
		for (const host of hosts) {
			const testURL = uposBuildURLWithHost(item.template, host);
			if (testURL) tasks.push({ objectIndex, host, testURL });
		}
	});
	let cursor = 0;
	const worker = async () => {
		while (true) {
			const taskIndex = cursor++;
			if (taskIndex >= tasks.length) return;
			const task = tasks[taskIndex];
			const result = await uposMeasureURL(task.testURL, {
				bytes: UPOS_LIST_SPEED_BYTES,
				timeout: UPOS_LIST_SPEED_TIMEOUT,
				allowGM: false,
			});
			resultsPerObject[task.objectIndex][task.host] = result;
		}
	};
	await Promise.all(Array.from({ length: Math.min(UPOS_LIST_SPEED_CONCURRENCY, tasks.length) }, () => worker()));

	let changed = false;
	const selectionSummaries: any[] = [];
	objects.forEach((item, objectIndex) => {
		const results = resultsPerObject[objectIndex];
		const hostIndex = new Map(hosts.map((host, index) => [host, index]));
		const sortedOkHosts = hosts
			.filter(host => results[host] && results[host].status === 'ok')
			.sort((a, b) => {
				const ra = results[a], rb = results[b];
				const sa = typeof ra.speed === 'number' ? ra.speed : -1;
				const sb = typeof rb.speed === 'number' ? rb.speed : -1;
				if (sa !== sb) return sb - sa;
				const ta = typeof ra.time === 'number' ? ra.time : Infinity;
				const tb = typeof rb.time === 'number' ? rb.time : Infinity;
				if (ta !== tb) return ta - tb;
				return (hostIndex.get(a) || 0) - (hostIndex.get(b) || 0);
			});
		const bestHost = sortedOkHosts[0] || '';
		bestHosts[objectIndex] = bestHost;
		const bestURL = bestHost ? uposBuildURLWithHost(item.template, bestHost) : '';
		selectionSummaries.push({
			template: item.template,
			bestHost,
			bestURL,
			ranking: sortedOkHosts.map(host => ({ host, result: results[host] })),
			results,
		});
		if (!bestHost || !bestURL) return; // 测速全部失败：保留原地址
		const obj = item.object;
		for (const key of ['baseUrl', 'base_url', 'url']) {
			if (typeof obj[key] === 'string' && obj[key] !== bestURL) {
				obj[key] = bestURL;
				changed = true;
			}
		}
	});
	console.log(`[UPOS][测速（从当前列表）] 结果（${objects.length} 个媒体对象 × ${hosts.length} 个 host）：`, selectionSummaries);
	return changed;
}

/** 提取 playurl 中所有媒体对象的主备地址，用于在控制台查看替换结果 */
function uposSummarizePlayurlData(data: any) {
	const result: { primary: string; backups: string[] }[] = [];
	const seen = new Set<any>();
	const visit = (node: any, depth: number) => {
		if (!node || typeof node !== 'object' || depth > 20 || seen.has(node)) return;
		seen.add(node);
		if (Array.isArray(node)) {
			node.forEach(d => visit(d, depth + 1));
			return;
		}
		const primary = typeof node.baseUrl === 'string' ? node.baseUrl : (typeof node.base_url === 'string' ? node.base_url : (typeof node.url === 'string' ? node.url : ''));
		const backups = Array.isArray(node.backupUrl) ? node.backupUrl : (Array.isArray(node.backup_url) ? node.backup_url : []);
		const isMedia = typeof node.baseUrl === 'string' || typeof node.base_url === 'string' || Array.isArray(node.backupUrl) || Array.isArray(node.backup_url) || typeof node.url === 'string';
		if (primary && isMedia) result.push({ primary, backups: backups.slice() });
		for (const key of Object.keys(node)) visit(node[key], depth + 1);
	};
	visit(data, 0);
	return result;
}

/** 智能模式重新请求 playurl（异步 hook 已接管原 XHR，需要自行取回 JSON；页面 fetch 失败时回退 GM 请求） */
async function uposFetchPlayurlJSON(url: string) {
	const request = async () => {
		const response = await fetch(url, { method: 'GET', credentials: 'include' });
		if (!response.ok) throw new Error(`HTTP ${response.status}`);
		return await response.json();
	};
	try {
		return await uposWithTimeout(request(), UPOS_LIST_TIMEOUT, '请求 playurl 超时');
	} catch (e) {
		debug.warn('UPOS：智能模式请求 playurl 失败，尝试 GM 请求', e);
		const response = await uposWithTimeout(
			GM.fetch(url, { method: 'GET', credentials: 'include' }, false),
			UPOS_LIST_TIMEOUT, '请求 playurl 超时'
		);
		if (!response.ok) throw new Error(`HTTP ${response.status}`);
		return await response.json();
	}
}
enum AREA {
	tw,
	hk,
	cn
}
class VideoLimit {
	/** 数据备份 */
	protected Backup: Record<string, any> = {};
	/** 通知组件 */
	protected toast?: Toast;
	/** 监听中 */
	protected listening = false;
	/** 播放数据备份 */
	__playinfo__: any;
	constructor() {
		// 处理非限制视频请求
		xhrHook('/playurl?', args => {
			const param = urlObj(args[1]);
			if (!uid && user.userStatus!.show1080p && user.userStatus!.accessKey.token) {
				param.appkey = "27eb53fc9058f8c3";
				param.access_key = user.userStatus!.accessKey.token; // 不登录高画质
			}
			if (param.fnval) {
				param.fnval = fnval;
				BLOD.pgc && (param.fnval = fnval_pgc);
			}; // 画质提升
			args[1] = objUrl(args[1], param);
			return !(BLOD.limit || BLOD.th)
		}, res => {
			try {
				const result = res.responseType === 'json' ? JSON.stringify(res.response) : res.responseText!;
				captureUposSample(result);
				const norValue = user.userStatus!.uposReplace.nor;
				const norHost = uposResolveHost(norValue);
				if (norHost || uposIsBackupMode(norValue)) {
					const nstr = this.uposReplace(result, norValue);
					norHost
						? toast.warning("已替换 UPOS 服务器，卡加载时请到设置中更换服务器或者禁用！", `CDN：${norValue}`, `UPOS：${norHost}`)
						: toast.warning("已使用备用 UPOS 地址（backupurl），卡加载时请到设置中更换服务器或者禁用！", `CDN：${norValue}`, "UPOS：backupurl");
					if (res.responseType === 'json') {
						res.response = JSON.parse(nstr);
					} else {
						res.response = res.responseText = nstr;
					}
				}
			} catch (e) { }
		}, false);
		// 智能（从视频地址）/测速（从当前列表）模式需要等待 host 测速后再回填地址：普通视频的 playurl 改用异步 hook 接管
		xhrHook.async('/playurl?', () => (
			!BLOD.limit && !BLOD.th && (
				uposIsSmartMode(user.userStatus?.uposReplace?.nor)
				|| user.userStatus?.uposReplace?.nor === UPOS_LIST_SPEED
			)
		), async (args) => {
			const json = await uposFetchPlayurlJSON(args[1]);
			try {
				const data = json && typeof json === 'object' && json.data ? json.data : json;
				if (user.userStatus?.uposReplace?.nor === UPOS_LIST_SPEED) {
					await uposApplyListSpeedSelection(data);
					toast.warning("已使用【测速（从当前列表）】优选 CDN 地址，卡加载时请到设置中更换服务器或者禁用！", `CDN：${UPOS_LIST_SPEED}`, "UPOS：测速（从当前列表）");
				} else {
					await uposApplySmartSelection(data);
					toast.warning("已使用【智能（从视频地址）】优选 CDN 地址，卡加载时请到设置中更换服务器或者禁用！", `CDN：${UPOS_SMART}`, "UPOS：智能（从视频地址）");
				}
			} catch (e) {
				debug.warn('UPOS：智能/列表测速优选失败，使用原始地址', e);
			}
			return { response: json, responseType: 'json', responseText: JSON.stringify(json) };
		}, false);
	}
	/** 开始监听 */
	enable() {
		if (this.listening) return;
		// 处理限制视频请求
		const disable = xhrHook.async('/playurl?', args => {
			const obj = urlObj(args[1]);
			this.updateVaribale(obj);
			return Boolean(BLOD.limit || BLOD.th)
		}, async (args) => {
			const response = BLOD.th ? await this._th(args) : await this._gat(args);
			try { captureUposSample(JSON.stringify(response)); } catch { }
			return { response, responseType: 'json', responseText: JSON.stringify(response) }
		}, false);
		this.disable = () => {
			disable();
			this.listening = false;
		}
		this.listening = true;
	}
	/** 处理泰区 */
	protected async _th(args: XMLHttpRequestOpenParams) {
		this.toast || (this.toast = toast.list());
		this.toast.data = ['泰区限制视频 >>>'];
		const obj = urlObj(args[1]);
		this.toast.push(`> aid：${BLOD.aid}`, `> cid：${BLOD.cid}`);
		obj.access_key = user.userStatus!.accessKey.token;
		if (!this.Backup[args[1]]) {
			try {
				networkMock();
				this.toast.push(`> 代理服务器：${user.userStatus!.videoLimit.th}`);
				this.Backup[args[1]] = { code: 0, message: "success", result: await this.th(obj) };
				this.toast.push('> 获取代理数据成功！');
				this.toast.type = 'success';
			} catch (e) {
				this.toast.push('> 代理出错！', <any>e);
				!obj.access_key && this.toast.push('> 代理服务器要求【账户授权】才能进一步操作！');
				this.toast.type = 'error';
				this.toast.delay = 4;
				return { code: -404, message: e, data: null };
			}
		}
		this.toast.delay = 4;
		delete this.toast;
		return this.__playinfo__ = this.Backup[args[1]];
	}
	/** 处理港澳台 */
	protected async _gat(args: XMLHttpRequestOpenParams) {
		this.toast || (this.toast = toast.list());
		this.toast.data = ['港澳台限制视频 >>>'];
		const obj = urlObj(args[1]);
		this.toast.push(`> aid：${BLOD.aid}`, `> cid：${BLOD.cid}`);
		obj.access_key = user.userStatus!.accessKey.token;
		if (!this.Backup[args[1]]) {
			try {
				if (user.userStatus!.videoLimit.server === '内置') {
					obj.module = 'bangumi';
					const upInfo = (<any>window).__INITIAL_STATE__?.upInfo;
					if (upInfo) {
						(upInfo.mid == 1988098633 || upInfo.mid == 2042149112) && (obj.module = 'movie');
					}
					this.toast.push(`> 代理服务器：内置`, `> 类型：${obj.module}`);
					const res = await apiBiliplusPlayurl(<any>obj);
					this.Backup[args[1]] = { code: 0, message: "success", result: res };
				} else {
					// networkMock();
					const res = await this.gat(obj);
					this.Backup[args[1]] = { code: 0, message: "success", result: res };
				}
				const gatValue = user.userStatus!.uposReplace.gat;
				const gatHost = uposResolveHost(gatValue);
				if (gatHost || uposIsBackupMode(gatValue)) {
					this.Backup[args[1]] = JSON.parse(this.uposReplace(JSON.stringify(this.Backup[args[1]]), gatValue));
					gatHost
						? toast.warning("已替换 UPOS 服务器，卡加载时请到设置中更换服务器或者禁用！", `CDN：${gatValue}`, `UPOS：${gatHost}`)
						: toast.warning("已使用备用 UPOS 地址（backupurl），卡加载时请到设置中更换服务器或者禁用！", `CDN：${gatValue}`, "UPOS：backupurl");
				} else if (uposIsSmartMode(gatValue)) {
					await uposApplySmartSelection(this.Backup[args[1]]);
					toast.warning("已使用【智能（从视频地址）】优选 CDN 地址，卡加载时请到设置中更换服务器或者禁用！", `CDN：${gatValue}`, "UPOS：智能（从视频地址）");
				} else if (gatValue === UPOS_LIST_SPEED) {
					await uposApplyListSpeedSelection(this.Backup[args[1]]);
					toast.warning("已使用【测速（从当前列表）】优选 CDN 地址，卡加载时请到设置中更换服务器或者禁用！", `CDN：${gatValue}`, "UPOS：测速（从当前列表）");
				};
				this.toast.push('> 获取代理数据成功！');
				this.toast.type = 'success';
			} catch (e) {
				this.toast.push('> 代理出错！', <any>e);
				!obj.access_key && this.toast.push('> 代理服务器要求【账户授权】才能进一步操作！');
				this.toast.type = 'error';
				this.toast.delay = 4;
				return { code: -404, message: e, data: null };
			}
		}
		this.toast.delay = 4;
		delete this.toast;
		return this.__playinfo__ = this.Backup[args[1]];
	}
	/** 停止监听 */
	disable() {
		this.listening = false;
	}
	/** 更新全局变量 */
	protected updateVaribale(obj: Record<string, string | number>) {
		obj.seasonId && (BLOD.ssid = <number>obj.seasonId);
		obj.episodeId && (BLOD.epid = <number>obj.episodeId);
		obj.ep_id && (BLOD.epid = <number>obj.ep_id);
		obj.aid && (BLOD.aid = Number(obj.aid)) && (BLOD.aid = <number>obj.aid);
		obj.avid && (BLOD.aid = Number(obj.avid)) && (BLOD.aid = <number>obj.avid);
		obj.cid && (BLOD.cid = Number(obj.cid)) && (BLOD.cid = <number>obj.cid);
	}
	/** 访问泰区代理 */
	protected async th(obj: Record<string, string | number>) {
		const d = await new ApiGlobalOgvPlayurl(<any>obj, user.userStatus!.videoLimit.th).toPlayurl();
		const thValue = user.userStatus!.uposReplace.th;
		const thHost = uposResolveHost(thValue);
		if (thHost) toast.warning("已替换 UPOS 服务器，卡加载时请到设置中更换服务器或者禁用！", `CDN：${thValue}`, `UPOS：${thHost}`);
		if (uposIsSmartMode(thValue)) {
			await uposApplySmartSelection(d);
			toast.warning("已使用【智能（从视频地址）】优选 CDN 地址，卡加载时请到设置中更换服务器或者禁用！", `CDN：${thValue}`, "UPOS：智能（从视频地址）");
			return d;
		}
		if (thValue === UPOS_LIST_SPEED) {
			await uposApplyListSpeedSelection(d);
			toast.warning("已使用【测速（从当前列表）】优选 CDN 地址，卡加载时请到设置中更换服务器或者禁用！", `CDN：${thValue}`, "UPOS：测速（从当前列表）");
			return d;
		}
		return JSON.parse(this.uposReplace(JSON.stringify(d), thValue));
	}
	/** 代理服务器序号 */
	protected area = 0;
	/** 访问港澳台代理 */
	protected async gat(obj: Record<string, string | number>): Promise<IPlayurlDash> {
		this.toast || (this.toast = toast.list());
		if (!user.userStatus!.videoLimit[<'tw'>AREA[this.area]]) throw new Error(`无有效代理服务器：${AREA[this.area]}`);
		const server = user.userStatus!.videoLimit[<'tw'>AREA[this.area]];
		obj.area = AREA[this.area];
		this.toast.push(`> 代理服务器：${server}`);
		try {
			// return await new ApiAppPgcPlayurl(<any>obj, server).getData();
			return <IPlayurlDash>await apiPlayurl(<any>obj, true, true, server);
		} catch (e) {
			this.toast.push('> 代理服务器返回异常！', e);
			if (this.toast) {
				this.toast.type = 'warning';
			}
			this.area++;
			if (this.area > 2)
				throw new Error('代理服务器不可用！');
			return await this.gat(obj);
		}
	}
	/** 用于过滤upos提示 */
	protected upos = false;
	/** 用于取消过滤upos提示 */
	protected timer?: number;
	/**
	 * 替换upos服务器
	 * @param str playurl或包含视频URL的字符串
	 * @param uposName 替换的服务器地址/设置值（当前服务器列表 host）；
	 * 为 {@link UPOS_BACKUP} 时改用每个媒体条目自带的 backupurl 地址
	 */
	protected uposReplace(str: string, uposName: string) {
		const host = uposResolveHost(uposName);
		let result = str;
		if (host) {
			result = str.replace(/:\\?\/\\?\/[^\/]+\\?\//g, () => `://${host}/`);
		} else if (uposIsBackupMode(uposName)) {
			try {
				const data = JSON.parse(str);
				if (!uposApplyBackupUrls(data)) return str;
				result = JSON.stringify(data);
			} catch {
				return str;
			}
		} else {
			return str;
		}
		this.upos = true;
		clearTimeout(this.timer);
		this.timer = setTimeout(() => this.upos = false, 1e3);
		try {
			const parsed = JSON.parse(result);
			console.log(`[UPOS][${host ? '指定服务器' : UPOS_BACKUP}] 主备结果：`, uposSummarizePlayurlData(parsed));
		} catch { }
		return result;
	}
}
/** 播放限制组件 */
export const videoLimit = new VideoLimit();

// 用户数据加载后立即校验 UPOS 设置值；不兼容的旧值或无效值直接重置为默认
user.addCallback(() => {
	uposNormalizeSettings();
});