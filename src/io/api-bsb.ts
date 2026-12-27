import { SBCategory, SBCategoryConfig, SBCategoryOption, SBSegmentBucket, SBActionType, SBTime } from "./api-sponsorblock";
import { user } from "../core/user";
import { debug } from "../utils/debug";
import { BSBCacheEntry, clearBSBCache, loadBSBCache, saveBSBCache } from "./bsb-cache";
import md5 from "md5";

/** 内置服务器（完整接口前缀，请求时直接拼接接口路径） */
export const BSB_BUILTIN_SERVER = 'https://bsb.prts.cc/api/';

/** 社区维护的服务器列表，首次运行（或尚未配置服务器）时拉取 */
export const BSB_SERVER_LIST_URL = 'https://nkbe.top/bilisponsorblock/servers.v4.json';

/** 拉取社区服务器列表的超时 /ms */
const SERVER_LIST_TIMEOUT = 10 * 1000;
/** 接口请求超时 /ms（哈希分桶查询必须尽快回退，写入类请求可以放宽） */
const REQUEST_TIMEOUT = { GET: 6 * 1000, POST: 15 * 1000 };
/** 服务器请求失败后的冷却时间 /ms，冷却期内优先使用其它服务器 */
const SERVER_COOLDOWN = 60 * 1000;
/** 服务器列表初始化失败后的重试间隔 /ms */
const SERVER_INIT_RETRY = 5 * 60 * 1000;

/**
 * 规范化服务器前缀：去除首尾空白，保证以 `/` 结尾。  
 * 服务器列表保存的是**完整接口前缀**（如 `https://bsb.prts.cc/api/`），
 * 请求时直接拼接接口路径（如 `skipSegments/abcd`）。
 * @param address 服务器地址
 */
export function normalizeBSBServer(address: string) {
	const trimmed = typeof address === 'string' ? address.trim() : '';
	if (!trimmed) return '';
	return trimmed.replace(/\/+$/, '') + '/';
}

/**
 * 校验并规范化手动输入的服务器前缀。  
 * **前缀需要手动输入完整**（含 `https://`，通常也含 `/api/`），不会自动补全接口路径。
 * @param input 手动输入的地址
 * @returns 规范化后的前缀，无效时为空字符串
 */
export function validateBSBServer(input: string) {
	const value = normalizeBSBServer(input);
	if (!value) return '';
	if (value.length > 2048) return '';
	try {
		const url = new URL(value);
		if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
		if (!url.hostname) return '';
		if (url.username || url.password) return '';
		if (url.search || url.hash) return '';
		return value;
	} catch {
		return '';
	}
}

/** 服务器列表去重（保留首次出现的顺序） */
function uniqueServers(list: string[]) {
	const result: string[] = [];
	for (const item of list) {
		const value = normalizeBSBServer(item);
		if (!value || result.indexOf(value) >= 0) continue;
		result.push(value);
	}
	return result;
}

/**
 * 读取用户配置的服务器前缀列表。  
 * 未配置时返回空数组（请求时会回退到内置服务器），以便管理界面如实展示配置状态。
 */
export function bsbGetServers() {
	const list = user.userStatus?.bsb?.servers;
	return Array.isArray(list)
		? uniqueServers(list.filter(d => typeof d === 'string' && !!validateBSBServer(d)))
		: [];
}

/** 实际参与请求的服务器列表：未配置时回退到内置服务器 */
function bsbEffectiveServers() {
	const servers = bsbGetServers();
	return servers.length ? servers : [BSB_BUILTIN_SERVER];
}

/**
 * 写入服务器列表。手动修改后即视为“已配置”，不再自动从社区列表覆盖。
 * @param servers 服务器前缀列表
 */
export function bsbSetServers(servers: string[]) {
	const status = user.userStatus?.bsb;
	if (!status) return;
	status.servers = uniqueServers(servers.filter(d => !!validateBSBServer(d)));
	status.serversInitialized = true;
	// 服务器变了，旧的片段缓存不能再复用
	videoCache.clear();
	prefixFetched.clear();
	inflightBuckets.clear();
	cacheEpoch++;
	cacheLoadPromise = Promise.resolve();
	persistTimer && clearTimeout(persistTimer);
	persistTimer = undefined;
	persistPromise = persistPromise.then(() => clearBSBCache());
	serverCooldown.clear();
}

/** 拉取社区维护的服务器列表，返回补全 `/api/` 后的完整前缀 */
export async function bsbFetchCommunityServers() {
	const response = await withTimeout(
		GM.fetch(BSB_SERVER_LIST_URL, {
			method: 'GET',
			headers: { 'cache-control': 'no-cache' }
		}, true),
		SERVER_LIST_TIMEOUT,
		'获取服务器列表超时'
	);
	if (!response.ok) throw new Error(`HTTP ${response.status}`);
	const data = await response.json() as { servers?: { url?: unknown }[] } | { url?: unknown }[];
	const entries: unknown[] = Array.isArray(data) ? data : (Array.isArray(data?.servers) ? data.servers : []);
	const servers = entries.map(d => {
		const raw = d && typeof d === 'object' && typeof (<{ url?: unknown }>d).url === 'string'
			? <string>(<{ url: string }>d).url
			: '';
		if (!raw) return '';
		try {
			const url = new URL(raw);
			if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
			// 列表下发的是站点根地址，接口前缀统一补 `/api/`
			const base = url.origin + url.pathname.replace(/\/+$/, '');
			return validateBSBServer(`${base}/api/`);
		} catch {
			return '';
		}
	}).filter(d => !!d);
	const result = uniqueServers(servers);
	if (!result.length) throw new Error('服务器列表为空');
	return result;
}

/** 是否正在进行首次服务器列表初始化 */
let serverInitPromise: Promise<void> | undefined;
/** 上次初始化失败的时间戳 */
let serverInitFailedAt = 0;

/**
 * 首次运行（或尚未配置服务器）时，从社区列表拉取可用服务器。  
 * 内置服务器始终排在首位；拉取失败时本次使用内置服务器，稍后重试。
 */
export function bsbEnsureServers() {
	if (serverInitPromise) return serverInitPromise;
	const status = user.userStatus?.bsb;
	if (!status || status.serversInitialized) return Promise.resolve();
	// 用户已经手动配置过：标记为已初始化，不要被社区列表覆盖
	if (bsbGetServers().length) {
		status.serversInitialized = true;
		return Promise.resolve();
	}
	if (Date.now() - serverInitFailedAt < SERVER_INIT_RETRY) return Promise.resolve();
	serverInitPromise = (async () => {
		try {
			const fetched = await bsbFetchCommunityServers();
			// 拉取期间用户可能已手动配置：保留用户配置，不要覆盖
			if (user.userStatus?.bsb?.serversInitialized && bsbGetServers().length) return;
			bsbSetServers([BSB_BUILTIN_SERVER, ...fetched]);
			status.serversUpdatedAt = Date.now();
			debug('空降助手：已获取社区服务器列表', fetched.length, '个');
		} catch (e) {
			serverInitFailedAt = Date.now();
			debug.error('空降助手：获取社区服务器列表失败，本次使用内置服务器', e);
		} finally {
			serverInitPromise = undefined;
		}
	})();
	return serverInitPromise;
}

/**
 * 从社区列表获取新服务器并追加到现有列表（保留用户手动添加的服务器与顺序）。  
 * @returns 新增数量与当前总数
 */
export async function bsbRefreshServers() {
	const fetched = await bsbFetchCommunityServers();
	const current = bsbGetServers();
	const merged = uniqueServers([...current, ...fetched]);
	bsbSetServers(merged);
	if (user.userStatus?.bsb) user.userStatus.bsb.serversUpdatedAt = Date.now();
	return { added: merged.length - current.length, total: merged.length };
}

/** 服务器失败冷却：地址 -> 可再次尝试的时间戳 */
const serverCooldown = new Map<string, number>();

/** 按“可用优先、冷却中的排到末尾”排序，保证回退顺序稳定 */
function orderedServers() {
	const now = Date.now();
	const servers = bsbEffectiveServers();
	const ready = servers.filter(d => (serverCooldown.get(d) ?? 0) <= now);
	const cooling = servers.filter(d => (serverCooldown.get(d) ?? 0) > now);
	return ready.concat(cooling);
}

/** 标记服务器暂时不可用 */
function markServerFailure(server: string) {
	serverCooldown.set(server, Date.now() + SERVER_COOLDOWN);
}

/** 为 Promise 添加超时，避免某个不可用服务器拖住整条回退链 */
function withTimeout<T>(promise: Promise<T>, timeout: number, message: string) {
	return new Promise<T>((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error(message)), timeout);
		promise.then(
			value => {
				clearTimeout(timer);
				resolve(value);
			},
			error => {
				clearTimeout(timer);
				reject(error);
			}
		);
	});
}

/**
 * 视频片段缓存：videoID -> { segments, timestamp }。  
 * 服务器按哈希前缀返回的桶里通常包含**多个视频**，因此把桶内所有视频都按 videoID 缓存，  
 * 后续访问同桶内的其它视频时可直接命中，无需再次请求该前缀。
 */
const videoCache = new Map<string, { segments: SBTime[]; timestamp: number }>();
/** 有片段数据的缓存有效期：1 小时 */
const VIDEO_CACHE_TTL = 60 * 60 * 1000;
/** 无片段数据的缓存有效期：10 分钟（避免把服务器临时故障缓存太久） */
const EMPTY_CACHE_TTL = 10 * 60 * 1000;
/** 缓存条目上限，超出后清理过期项并按插入顺序淘汰 */
const VIDEO_CACHE_LIMIT = 3000;
/**
 * 已请求过的哈希前缀 -> 请求时间戳。  
 * 桶里没返回的视频说明当时没有数据，短时间内不必为同前缀的其它视频再请求一次。
 */
const prefixFetched = new Map<string, number>();
/** 前缀标记有效期：比视频缓存短，避免新提交的数据被压制太久 */
const PREFIX_FETCH_TTL = 10 * 60 * 1000;
/** 缓存是否已从持久化存储加载 */
let cacheLoadPromise: Promise<void> | undefined;
/** 缓存代际：清空缓存时递增，用于丢弃仍在途的旧加载/写入结果 */
let cacheEpoch = 0;
/** 持久化写入防抖定时器 */
let persistTimer: number | undefined;
/** 串行化持久化写入，避免旧数据覆盖新数据 */
let persistPromise: Promise<void> = Promise.resolve();

/** 缓存条目对应的有效期 */
function cacheTtl(segments: SBTime[]) {
	return segments.length ? VIDEO_CACHE_TTL : EMPTY_CACHE_TTL;
}

/** 清理过期项并限制缓存总量 */
function trimVideoCache(now = Date.now()) {
	if (videoCache.size <= VIDEO_CACHE_LIMIT) return;
	videoCache.forEach((value, key) => {
		now - value.timestamp >= cacheTtl(value.segments) && videoCache.delete(key);
	});
	while (videoCache.size > VIDEO_CACHE_LIMIT) {
		const key = videoCache.keys().next().value;
		if (key === undefined) break;
		videoCache.delete(key);
	}
}

/** 从持久化存储恢复缓存（只执行一次） */
function ensureVideoCacheLoaded() {
	if (!cacheLoadPromise) {
		const epoch = cacheEpoch;
		cacheLoadPromise = loadBSBCache().then(entries => {
			// 加载期间服务器列表可能已变动并清空缓存，旧数据直接丢弃
			if (epoch !== cacheEpoch) return;
			const now = Date.now();
			entries.forEach(d => {
				const ttl = cacheTtl(d.segments);
				if (d.expired <= now) return;
				// 存储里只有过期时间，按有效期反推写入时间
				videoCache.set(d.videoID, { segments: d.segments, timestamp: d.expired - ttl });
			});
			trimVideoCache(now);
		});
	}
	return cacheLoadPromise;
}

/** 把当前内存缓存写入持久化存储（防抖，避免批量查询时频繁写） */
function schedulePersist() {
	persistTimer && clearTimeout(persistTimer);
	persistTimer = setTimeout(() => {
		persistTimer = undefined;
		persistVideoCache();
	}, 500);
}

/** 立即写入持久化存储 */
function persistVideoCache() {
	const now = Date.now();
	const entries: BSBCacheEntry[] = [];
	videoCache.forEach((value, key) => {
		const expired = value.timestamp + cacheTtl(value.segments);
		if (expired <= now) {
			videoCache.delete(key);
			return;
		}
		entries.push({ videoID: key, segments: value.segments, expired });
	});
	persistPromise = persistPromise.then(() => saveBSBCache(entries));
}

/** 读取视频缓存，未命中或已过期时返回 `undefined` */
function readVideoCache(videoID: string) {
	const cached = videoCache.get(videoID);
	if (!cached) return undefined;
	if (Date.now() - cached.timestamp >= cacheTtl(cached.segments)) {
		videoCache.delete(videoID);
		return undefined;
	}
	return cached.segments;
}

/** 写入视频缓存，顺带清理过期项并限制缓存总量 */
function writeVideoCache(entries: { videoID: string; segments: SBTime[] }[]) {
	if (!entries.length) return;
	const now = Date.now();
	entries.forEach(d => {
		// 先删除再写入，保证 Map 的插入顺序即为最近使用顺序，淘汰时优先丢弃最旧的
		videoCache.delete(d.videoID);
		videoCache.set(d.videoID, { segments: d.segments, timestamp: now });
	});
	trimVideoCache(now);
	schedulePersist();
}

/** 立即把防抖中的缓存写入存储 */
function flushPersist() {
	if (persistTimer === undefined) return;
	clearTimeout(persistTimer);
	persistTimer = undefined;
	persistVideoCache();
}

// 页面隐藏/关闭前尽量把还没落盘的缓存写入存储
if (typeof window !== 'undefined') {
	window.addEventListener('pagehide', flushPersist);
	if (typeof document !== 'undefined') {
		document.addEventListener('visibilitychange', () => {
			document.visibilityState === 'hidden' && flushPersist();
		});
	}
}

/** 空降助手分类表 */
export const BSB_CATEGORIES: SBCategoryConfig[] = [
	{ name: <SBCategory>'sponsor', label: '赞助/恰饭', color: '#00d400', option: SBCategoryOption.AutoSkip },
	{ name: <SBCategory>'selfpromo', label: '无偿/自我推广', color: '#ffff00', option: SBCategoryOption.ManualSkip },
	{ name: <SBCategory>'interaction', label: '三连/互动提醒', color: '#cc00ff', option: SBCategoryOption.ManualSkip },
	{ name: <SBCategory>'intro', label: '过场/开场动画', color: '#00ffff', option: SBCategoryOption.ManualSkip },
	{ name: <SBCategory>'outro', label: '鸣谢/结束画面', color: '#0202ed', option: SBCategoryOption.ManualSkip },
	{ name: <SBCategory>'preview', label: '回顾/概要', color: '#008fd6', option: SBCategoryOption.ShowOverlay },
	{ name: <SBCategory>'filler', label: '离题闲聊/玩笑', color: '#7300ff', option: SBCategoryOption.Disabled },
	{ name: <SBCategory>'music_offtopic', label: '音乐:非音乐部分', color: '#ff9900', option: SBCategoryOption.AutoSkip },
	{ name: <SBCategory>'padding', label: '填充内容/前黑/后黑', color: '#222222', option: SBCategoryOption.AutoSkip },
	{ name: <SBCategory>'exclusive_access', label: '独家访问/抢先体验', color: '#008a5c', option: SBCategoryOption.ShowOverlay },
	{ name: <SBCategory>'poi_highlight', label: '精彩时刻/重点', color: '#ff1684', option: SBCategoryOption.ManualSkip },
	{ name: <SBCategory>'jumpscare', label: '跳吓', color: '#e53935', option: SBCategoryOption.AutoSkip }
];

/** 空降助手 API 返回 */
export interface BSBResponse<T> {
	/** 数据，失败时为 `null` */
	data: T | null;
	/** HTTP 状态码，网络错误为 `-1` */
	status: number;
}

/**
 * SHA-256 十六进制摘要。  
 * 服务器按 **SHA-256(bvid) 的前 4 位** 分桶下发片段，摘要算法必须与服务器一致，  
 * 因此不能用其它非标准摘要兜底（否则永远拿不到属于本稿件的桶）。
 * @param value 待摘要文本
 */
export async function sha256Hex(value: string): Promise<string> {
	const subtle = (<any>crypto)?.subtle;
	// WebCrypto 仅在安全上下文可用；不可用时回退到纯 JS 实现（结果与 WebCrypto 一致）
	if (subtle) {
		const buffer = await subtle.digest('SHA-256', new TextEncoder().encode(value));
		return Array.from(new Uint8Array(buffer)).map(d => d.toString(16).padStart(2, '0')).join('');
	}
	return sha256HexPure(value);
}

/** SHA-256 轮常量 */
const sha256K = [
	0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
	0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
	0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
	0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
	0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
	0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
	0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
	0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
];

/** 纯 JS 实现的 SHA-256（32 位字数组），用于无 WebCrypto 的环境 */
function sha256HexPure(value: string) {
	const bytes = new TextEncoder().encode(value);
	const bitLen = bytes.length * 8;
	// 末尾补 0x80，再补零至 56 字节对齐，最后写入 64 位长度
	const total = Math.ceil((bytes.length + 9) / 64) * 64;
	const buf = new Uint8Array(total);
	buf.set(bytes);
	buf[bytes.length] = 0x80;
	const view = new DataView(buf.buffer);
	// 长度按 64 位大端写入；文本长度远小于 2^32 字节，高 32 位恒为 0
	view.setUint32(total - 4, bitLen >>> 0, false);
	view.setUint32(total - 8, Math.floor(bitLen / 0x100000000), false);
	const h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
	const w = new Uint32Array(64);
	const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
	for (let off = 0; off < total; off += 64) {
		for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4, false);
		for (let i = 16; i < 64; i++) {
			const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
			const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
			w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
		}
		let [a, b, c, d, e, f, g, hh] = h;
		for (let i = 0; i < 64; i++) {
			const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
			const ch = (e & f) ^ (~e & g);
			const t1 = (hh + S1 + ch + sha256K[i] + w[i]) >>> 0;
			const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
			const maj = (a & b) ^ (a & c) ^ (b & c);
			const t2 = (S0 + maj) >>> 0;
			hh = g; g = f; f = e;
			e = (d + t1) >>> 0;
			d = c; c = b; b = a;
			a = (t1 + t2) >>> 0;
		}
		h[0] = (h[0] + a) >>> 0; h[1] = (h[1] + b) >>> 0; h[2] = (h[2] + c) >>> 0; h[3] = (h[3] + d) >>> 0;
		h[4] = (h[4] + e) >>> 0; h[5] = (h[5] + f) >>> 0; h[6] = (h[6] + g) >>> 0; h[7] = (h[7] + hh) >>> 0;
	}
	return h.map(d => d.toString(16).padStart(8, '0')).join('');
}

/**
 * 计算视频ID的哈希前缀（4 位十六进制），服务器以此分桶下发片段。  
 * 全程只发送前缀，不泄露完整哈希。
 */
export async function bsbHashPrefix(videoID: string) {
	return (await sha256Hex(videoID)).slice(0, 4);
}

/**
 * 向空降助手服务器发起请求，依次尝试主服务器及镜像。  
 * 使用 GM.fetch(sw=true) 走后台脚本发请求，避免页面 fetch 被 hook 转 XHR。  
 * @param type 请求方法
 * @param endpoint 接口路径
 * @param data GET 时作为查询参数，其他方法作为 JSON 请求体
 * @param headers 附加请求头，用于忽略服务器缓存等场景
 * @param query 附带到 URL 上的查询参数（部分 POST 接口只接受 URL 参数，如 setUsername）
 * @param stopOnNotFound 404 时是否直接停止回退（片段哈希桶的 404 表示“没有数据”）
 */
export async function bsbRequest<T>(type: 'GET' | 'POST', endpoint: string, data?: Record<string, any>, headers?: Record<string, string>, query?: Record<string, any>, stopOnNotFound = true): Promise<BSBResponse<T>> {
	// 内部请求头：设置 Origin、Referer、扩展版本
	const defaultHeaders: Record<string, string> = {
		'Origin': 'https://github.com/hmjz100/Bilibili-Old',
		'Referer': 'https://github.com/hmjz100/Bilibili-Old',
		'x-ext-version': _Slug_ || 'unknown'
	};
	const requestHeaders = { ...defaultHeaders, ...headers, ...(data && type !== 'GET' ? { 'Content-Type': 'application/json' } : {}) };

	// 首次运行/未配置时先补齐服务器列表（失败也不影响本次使用内置服务器）
	await bsbEnsureServers();

	let notFound = false;
	/** 记录最后一个“业务性”失败状态（400/405 等），所有服务器都失败时返回它而不是 -1 */
	let lastStatus = -1;
	const servers = orderedServers();
	const timeout = type === 'GET' ? REQUEST_TIMEOUT.GET : REQUEST_TIMEOUT.POST;
	for (const server of servers) {
		try {
			let url = server + endpoint;
			if (type === 'GET') {
				url = appendQuery(url, data);
			} else if (query) {
				url = appendQuery(url, query);
			}
			// 使用 GM.fetch(sw=true) 走后台脚本，避免页面 fetch 被 hook
			const response = await withTimeout(
				GM.fetch(url, {
					method: type,
					headers: requestHeaders,
					body: data && type !== 'GET' ? JSON.stringify(data) : undefined
				}, true), // sw=true 走后台脚本发请求
				timeout,
				`${server} 请求超时`
			);
			if (response.status === 404) {
				// 404 表示该前缀没有片段数据，属于正常响应而非服务器故障，无需继续回退
				if (stopOnNotFound) {
					notFound = true;
					break;
				}
				// 用户相关接口的 404 可能只是该镜像没有这个接口，继续尝试其它服务器
				lastStatus = 404;
				continue;
			}
			if (!response.ok) {
				// 5xx/403/429 视为服务器暂时不可用，冷却期内优先使用其它服务器
				if (response.status >= 500 || response.status === 403 || response.status === 429) markServerFailure(server);
				else lastStatus = response.status;
				continue;
			}
			// 部分接口（如 voteOnSponsorTime、setUsername）成功时返回空响应或纯文本，不能直接 response.json()
			const text = await response.text();
			let resultData: unknown = null;
			if (text) {
				try {
					resultData = JSON.parse(text);
				} catch {
					resultData = text;
				}
			}
			serverCooldown.delete(server);
			return { data: <T>resultData, status: response.status };
		} catch (e) {
			markServerFailure(server);
			debug.debug('空降助手：服务器请求失败，尝试下一个', server, e);
			// 尝试下一个服务器
		}
	}
	return { data: null, status: notFound ? 404 : lastStatus };
}

/** 把查询参数编码后拼接到 URL 上（键值均做 URL 编码） */
function appendQuery(url: string, query?: Record<string, any>) {
	if (!query) return url;
	const params = Object.entries(query)
		.filter(([, value]) => value !== undefined && value !== null)
		.map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
	return params.length ? `${url}${url.includes('?') ? '&' : '?'}${params.join('&')}` : url;
}

/**
 * 拉取哈希前缀桶，并把桶内所有视频写入视频缓存。  
 * 服务器对 `<前缀>/skipSegments/<prefix>` 不接受任何查询参数，忽略缓存只能靠请求头。
 * @param prefix 4 位哈希前缀
 * @param noCache 是否要求服务器忽略缓存
 */
async function bsbFetchBuckets(prefix: string, noCache = false) {
	const epoch = cacheEpoch;
	const response = await bsbRequest<SBSegmentBucket[]>('GET', `skipSegments/${prefix}`, undefined, noCache ? {
		'X-SKIP-CACHE': '1',
		'cache-control': 'no-cache'
	} : undefined);
	// 服务器异常时可能下发非数组（如错误 JSON），统一按空桶处理，避免后续 find/forEach 抛错
	const buckets = Array.isArray(response.data) ? response.data : [];
	// 200/404 都是有效响应；-1 表示所有服务器都失败，不能写入缓存
	const ok = response.status === 200 || response.status === 404;
	// 请求期间服务器列表被修改：本次响应可能来自旧服务器，不写入缓存
	if (ok && epoch !== cacheEpoch) return { buckets, status: response.status, ok: false };
	if (ok) prefixFetched.set(prefix, Date.now());
	if (ok && buckets.length) {
		writeVideoCache(buckets
			.filter(d => d && typeof d.videoID === 'string')
			.map(d => ({ videoID: d.videoID, segments: Array.isArray(d.segments) ? d.segments : [] })));
	}
	return { buckets, status: response.status, ok };
}

/** 正在请求中的哈希前缀，避免同一前缀并发重复请求 */
const inflightBuckets = new Map<string, ReturnType<typeof bsbFetchBuckets>>();

/**
 * 带并发去重的桶请求。  
 * 同一前缀在页面内只会真正发起一次请求，其余调用共享结果；`noCache` 请求不参与去重。
 */
function fetchBuckets(prefix: string, noCache = false) {
	if (noCache) return bsbFetchBuckets(prefix, true);
	const pending = inflightBuckets.get(prefix);
	if (pending) return pending;
	const request = bsbFetchBuckets(prefix);
	inflightBuckets.set(prefix, request);
	const cleanup = () => {
		if (inflightBuckets.get(prefix) === request) inflightBuckets.delete(prefix);
	};
	request.then(cleanup, cleanup);
	return request;
}

/**
 * 获取稿件的空降片段。  
 * 优先命中按 videoID 建立的缓存；未命中时请求一次哈希前缀桶，  
 * 并把桶内所有视频一并缓存，供后续访问同桶视频时复用。
 * @param bvid 稿件 bvid
 * @param ignoreCache 跳过本地缓存并请求服务器忽略缓存
 * @returns 片段列表与请求状态（`-1` 表示所有服务器都失败）
 */
export async function bsbGetSegments(bvid: string, ignoreCache = false) {
	await ensureVideoCacheLoaded();
	if (!ignoreCache) {
		const cached = readVideoCache(bvid);
		if (cached) return { segments: cached, status: 200 };
	}
	const prefix = await bsbHashPrefix(bvid);
	if (!ignoreCache) {
		// 该前缀刚请求过：桶里没有这个视频，说明当时没有数据，不必重复请求
		const fetchedAt = prefixFetched.get(prefix);
		if (fetchedAt && Date.now() - fetchedAt < PREFIX_FETCH_TTL) {
			const segments: SBTime[] = [];
			writeVideoCache([{ videoID: bvid, segments }]);
			return { segments, status: 200 };
		}
	}
	const epoch = cacheEpoch;
	const { buckets, status, ok } = await fetchBuckets(prefix, ignoreCache);
	const bucket = buckets.find(d => d.videoID === bvid);
	const segments = bucket && Array.isArray(bucket.segments) ? bucket.segments : [];
	// 该视频在本桶中无数据（或 404）时也缓存空结果，避免短时间内重复请求
	ok && epoch === cacheEpoch && writeVideoCache([{ videoID: bvid, segments }]);
	return { segments, status };
}

/**
 * 批量获取多个稿件的空降片段，按 videoID 缓存并合并同前缀请求。  
 * 返回 Map 只包含**成功获取**的稿件；请求失败的稿件不返回，以便调用方下次重试。
 * @param bvids 稿件 bvid 列表
 */
export async function bsbGetSegmentsBatch(bvids: string[]) {
	const result = new Map<string, SBTime[]>();
	if (!bvids.length) return result;
	await ensureVideoCacheLoaded();
	const missing: string[] = [];
	for (const bvid of bvids) {
		const cached = readVideoCache(bvid);
		if (cached) result.set(bvid, cached);
		else missing.push(bvid);
	}
	if (!missing.length) return result;
	// 按哈希前缀分组，同组只需请求一次
	const groups = new Map<string, string[]>();
	for (const bvid of missing) {
		const prefix = await bsbHashPrefix(bvid);
		const fetchedAt = prefixFetched.get(prefix);
		if (fetchedAt && Date.now() - fetchedAt < PREFIX_FETCH_TTL) {
			const segments: SBTime[] = [];
			result.set(bvid, segments);
			writeVideoCache([{ videoID: bvid, segments }]);
			continue;
		}
		const group = groups.get(prefix) ?? [];
		group.push(bvid);
		groups.set(prefix, group);
	}
	debug('空降助手：查询推荐视频', bvids.length, '个稿件（缓存命中', bvids.length - missing.length, '）', groups.size, '个分桶');
	const entries = Array.from(groups.entries());
	const concurrency = 4;
	for (let i = 0; i < entries.length; i += concurrency) {
		await Promise.all(entries.slice(i, i + concurrency).map(async ([prefix, groupBvids]) => {
			try {
				const { buckets, ok } = await fetchBuckets(prefix);
				// 所有服务器都失败：不返回结果也不写缓存，交给下次扫描重试
				if (!ok) return;
				const found = new Map<string, SBTime[]>();
				buckets.forEach(d => found.set(d.videoID, Array.isArray(d.segments) ? d.segments : []));
				const empty: { videoID: string; segments: SBTime[] }[] = [];
				for (const bvid of groupBvids) {
					const segments = found.get(bvid) ?? [];
					result.set(bvid, segments);
					// 桶内确实没有该视频时才缓存空结果
					!found.has(bvid) && empty.push({ videoID: bvid, segments });
				}
				empty.length && writeVideoCache(empty);
			} catch (e) {
				debug.error('空降助手：查询推荐视频出错', prefix, e);
			}
		}));
	}
	return result;
}

/**
 * 手动刷新某个稿件的视频缓存。  
 * 提交新片段后调用，保证后续命中缓存时也能看到刚提交的数据。
 * @param bvid 稿件 bvid
 * @param segments 该稿件的全部原始片段
 */
export async function bsbCacheVideoSegments(bvid: string, segments: SBTime[]) {
	// 确保先恢复持久化缓存，避免这次写入把存储里其它视频的缓存覆盖掉
	await ensureVideoCacheLoaded();
	writeVideoCache([{ videoID: bvid, segments }]);
}

/** 投票类型 */
export enum BSBVoteType {
	/** 踩 */
	Down = 0,
	/** 顶 */
	Up = 1
}

/**
 * 对片段投票
 * @param UUID 片段 UUID
 * @param type 0 踩 / 1 顶
 * @param category 分类投票时传入新的分类
 */
export async function bsbVote(UUID: string, type: BSBVoteType, category?: SBCategory) {
	const userID = bsbGetPrivateUserID() || await bsbUserID();
	const { status } = await bsbRequest('POST', 'voteOnSponsorTime', {
		UUID,
		userID,
		...(category ? { category } : { type })
	});
	return status;
}

/**
 * 提交新片段
 * @param bvid 稿件 bvid
 * @param cid 分P cid
 * @param segments 待提交片段
 * @param videoDuration 视频时长
 * @returns 服务器返回的片段（带正式 UUID）
 */
export async function bsbSubmitSegments(bvid: string, cid: string, segments: SBTime[], videoDuration: number) {
	const userID = bsbGetPrivateUserID() || await bsbUserID();
	const { data, status } = await bsbRequest<SBTime[]>('POST', 'skipSegments', {
		videoID: bvid,
		cid,
		userID,
		// 只提交服务器需要的字段，避免本地草稿的 UUID/来源等字段干扰服务器
		segments: segments.map(d => ({
			segment: [d.segment[0], d.segment[1]],
			category: d.category,
			actionType: d.actionType ?? 'skip',
			description: d.description ?? ''
		})),
		videoDuration
	});
	return { segments: data ?? [], status };
}

/** 记录一次完整跳过，用于服务器统计 */
export async function bsbViewedVideoSponsorTime(UUID: string) {
	await bsbRequest('POST', 'viewedVideoSponsorTime', { UUID });
}

/**
 * 用户信息（GET /api/userInfo 的默认字段）
 */
export interface BSBUserInfo {
	/** 公开用户 ID（由私人 ID 经过 5000 次 SHA-256 得到） */
	userID: string;
	userName: string;
	minutesSaved: number;
	segmentCount: number;
	ignoredSegmentCount: number;
	viewCount: number;
	ignoredViewCount: number;
	warnings: number;
	reputation: number;
	vip: number | boolean;
	lastSegmentID?: string;
}

/**
 * 把用户填写的私人 ID 规范化为实际用于 API 的本地 userID。  
 * 沿用原有逻辑：留空则生成一个新的私人 ID；< 30 字符时计算小写 MD5（32 位）；>= 30 字符时直接使用原值。  
 * 转换只在请求与计算公开 ID 时进行，不替换用户保存的输入。
 */
export function bsbNormalizePrivateID(privateId: string) {
	const value = privateId || '';
	if (!value) return '';
	return value.length < 30 ? md5(value).toLowerCase() : value;
}

/**
 * 获取用于 API 请求的私人 userID（经过 {@link bsbNormalizePrivateID} 规范化）。  
 * 这是服务器接口 `userID` 参数实际收到的值，也是计算公开 ID 的输入。
 */
export function bsbGetPrivateUserID() {
	return bsbNormalizePrivateID(user.userStatus?.bsb?.privateId || '');
}

/** 生成 32 位随机私人 ID（字母数字），用于私人 ID 留空时填充 */
export function bsbGeneratePrivateID() {
	const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
	const bytes = crypto.getRandomValues(new Uint8Array(32));
	return Array.from(bytes, d => chars[d % chars.length]).join('');
}

/** 私人 ID -> 公开 ID 的计算缓存，避免设置面板反复执行 5000 次 SHA-256 */
const publicIdCache = new Map<string, Promise<string>>();

/**
 * 根据私人 ID 计算公开 ID：连续进行 5000 次 SHA-256（十六进制小写）。  
 * 与 SponsorBlock 服务端 `getHash` / 上游扩展的算法一致；公开 ID 不可修改。
 */
export function bsbGetPublicUserID(privateId: string): Promise<string> {
	if (!privateId) return Promise.resolve('');
	const cached = publicIdCache.get(privateId);
	if (cached) return cached;
	const task = (async () => {
		let hash = privateId;
		for (let i = 0; i < 5000; i++) hash = await sha256Hex(hash);
		return hash;
	})();
	publicIdCache.set(privateId, task);
	task.catch(() => publicIdCache.delete(privateId));
	if (publicIdCache.size > 8) {
		const oldest = publicIdCache.keys().next().value;
		oldest !== undefined && publicIdCache.delete(oldest);
	}
	return task;
}

/**
 * 获取当前用户数据（提交片段数、节省时间、观看次数、声望等）。  
 * 使用私人 userID 请求 `/api/userInfo`，返回公开 ID、用户名与统计数据。
 */
export function bsbGetUserInfo() {
	const userID = bsbGetPrivateUserID();
	if (!userID) return Promise.resolve({ data: null, status: 400 } as BSBResponse<BSBUserInfo>);
	return bsbRequest<BSBUserInfo>('GET', 'userInfo', { userID }, undefined, undefined, false);
}

/** 读取当前用户名（未设置时服务器返回公开 ID） */
export function bsbGetUsername() {
	const userID = bsbGetPrivateUserID();
	if (!userID) return Promise.resolve({ data: null, status: 400 } as BSBResponse<{ userName: string }>);
	return bsbRequest<{ userName: string }>('GET', 'getUsername', { userID }, undefined, undefined, false);
}

/**
 * 修改当前用户名。  
 * 留空表示恢复默认显示（服务器要求传入公开 ID 才会删除自定义用户名）。  
 * 服务器对同一用户限制为每分钟修改一次。
 */
export async function bsbSetUsername(username: string) {
	const userID = bsbGetPrivateUserID();
	if (!userID) return { data: null, status: 400 } as BSBResponse<string>;
	const name = username.trim();
	if (name.length > 64) return { data: null, status: 400 } as BSBResponse<string>;
	// setUsername 只读取 URL 参数，因此通过 query 传递，而不是 JSON 请求体
	return bsbRequest<string>('POST', 'setUsername', undefined, undefined, {
		userID,
		username: name || await bsbGetPublicUserID(userID)
	}, false);
}

/**
 * 匿名用户ID，首次访问时生成。  
 * 仅在未设置私人 ID 时作为写入类请求的回退，使用扩展存储保证跨页面一致。
 */
async function bsbUserID() {
	const key = 'bsbUserID';
	let userID: string | undefined;
	try {
		userID = await GM.getValue<string>(key);
	} catch {
		userID = undefined;
	}
	if (!userID) {
		userID = Array.from(crypto.getRandomValues(new Uint32Array(36)), d => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'[d % 62]).join('');
		try {
			GM.setValue(key, userID);
		} catch {
			// 存储失败时仅本次会话有效，不影响投票
		}
	}
	return userID;
}