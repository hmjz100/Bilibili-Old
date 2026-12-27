import md5 from "md5";

/** WBI 签名混淆表（与 B 站前端一致） */
const mixinKeyEncTab = [
	46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49,
	33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13, 37, 48, 7, 16, 24, 55, 40,
	61, 26, 17, 0, 1, 60, 51, 30, 4, 22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11,
	36, 20, 34, 44, 52,
];

/** WBI 密钥缓存时长 /ms（nav 返回的 img_key/sub_key 每日更新） */
const WBI_KEY_TTL = 60 * 60 * 1000;
/** 缓存的 mixin_key */
let wbiMixinKey = '';
/** 缓存过期时间 */
let wbiKeyExpire = 0;
/** 正在获取密钥的 Promise（并发去重） */
let wbiKeyPromise: Promise<string> | undefined;

/** 从 nav 的 img_url / sub_url 中提取密钥并重排得到 mixin_key */
function getMixinKeyFromUrls(imgUrl: string, subUrl: string) {
	const imgKey = imgUrl.slice(imgUrl.lastIndexOf('/') + 1).split('.')[0];
	const subKey = subUrl.slice(subUrl.lastIndexOf('/') + 1).split('.')[0];
	const raw = imgKey + subKey;
	return mixinKeyEncTab.map(d => raw[d]).join('').slice(0, 32);
}

async function fetchMixinKey() {
	const response = await fetch('https://api.bilibili.com/x/web-interface/nav', { credentials: 'omit' });
	const json = await response.json();
	const imgUrl = json?.data?.wbi_img?.img_url;
	const subUrl = json?.data?.wbi_img?.sub_url;
	if (typeof imgUrl !== 'string' || typeof subUrl !== 'string') throw new Error('WBI：获取密钥失败');
	return getMixinKeyFromUrls(imgUrl, subUrl);
}

/** 获取 WBI mixin_key（带缓存）；nav 接口未登录时也会返回密钥 */
export function getWbiMixinKey() {
	if (wbiMixinKey && Date.now() < wbiKeyExpire) return Promise.resolve(wbiMixinKey);
	if (wbiKeyPromise) return wbiKeyPromise;
	wbiKeyPromise = fetchMixinKey().then(key => {
		wbiMixinKey = key;
		wbiKeyExpire = Date.now() + WBI_KEY_TTL;
		return key;
	}).finally(() => {
		wbiKeyPromise = undefined;
	});
	return wbiKeyPromise;
}

/** 清除 WBI 密钥缓存（签名失效时调用） */
export function clearWbiKeyCache() {
	wbiMixinKey = '';
	wbiKeyExpire = 0;
}

/**
 * 计算 WBI 签名（wts + w_rid），返回可直接拼到 URL 后的查询串。  
 * 规则：过滤键名中的 `!'()*`，按参数名排序，值去除 `!'()*` 并编码，拼接 mixin_key 后取 MD5。
 */
export async function wbiSignedQuery(params: Record<string, string | number | undefined | null>) {
	const mixinKey = await getWbiMixinKey();
	const all: Record<string, string | number> = {};
	Object.keys(params).forEach(key => {
		const value = params[key];
		if (value === undefined || value === null || /[!'()*]/.test(key)) return;
		all[key] = value;
	});
	all.wts = Math.round(Date.now() / 1000);
	const query = Object.keys(all).sort().map(key =>
		`${encodeURIComponent(key)}=${encodeURIComponent(String(all[key]).replace(/[!'()*]/g, ''))}`
	).join('&');
	const w_rid = md5(query + mixinKey);
	return `${query}&w_rid=${w_rid}`;
}