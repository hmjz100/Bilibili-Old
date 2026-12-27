import { getCookies } from "../utils/cookie";
import { debug } from "../utils/debug";
import { urlObj } from "../utils/format/url";
import { jsonpHook } from "../utils/hook/node";
import { xhrHook } from "../utils/hook/xhr";

/** 投币接口（旧版页面与新版 web 端为同一接口） */
const COIN_ADD_URL = 'x/web-interface/coin/add';
/** 旧版页面的投币状态接口（JSONP） */
const ARCHIVE_COINS_URL = 'api.bilibili.com/x/web-interface/archive/coins';
/** 新版 web 端使用的稿件关系接口（包含当前用户的投币枚数 data.coin） */
const ARCHIVE_RELATION_URL = 'https://api.bilibili.com/x/web-interface/archive/relation';

/**
 * 把新版 web 端的投币上限规则映射为旧版页面能正确计算的 copyright 值。  
 * 现行 web 端规则：copyright 为 1 或 3 的稿件最多可投 2 枚，其余为 1 枚。  
 * 旧版页面按 `3 - copyright - coinMultiply` 判断是否投满、按 `3 - copyright` 计算可选枚数，  
 * 所以 copyright=3 的稿件会被算成 `3 - 3 - 0 = 0`（已投满），投币时误报“对本稿件的投币枚数已用完”。  
 * 这里映射为旧公式能正确计算的等价值：可投 2 枚 -> 1，可投 1 枚 -> 2。
 */
export function normalizeCoinCopyright(copyright: unknown) {
	const value = Number(copyright);
	return value === 1 || value === 3 ? 1 : 2;
}

/** 规范化视频信息响应中的 copyright 字段（兼容 view/detail 的 View 与 view 的 data） */
export function normalizeCoinCopyrightResponse(res: any) {
	try {
		if (res && typeof res === 'object') {
			const view = res.data?.View || res.View;
			if (view && typeof view === 'object' && 'copyright' in view) view.copyright = normalizeCoinCopyright(view.copyright);
			const data = res.data;
			if (data && typeof data === 'object' && 'copyright' in data) data.copyright = normalizeCoinCopyright(data.copyright);
		}
	} catch (e) {
		debug.error('规范化稿件版权标志失败', e);
	}
	return res;
}

/**
 * 修复旧版页面的投币请求。  
 * 旧版 av/bangumi/播单/稍后再看等页面请求 `POST //api.bilibili.com/x/web-interface/coin/add` 时，  
 * 只携带了 `aid`、`multiply`（部分携带 `select_like`、`cross_domain`），缺少新版接口必需的  
 * `csrf`（即 cookie `bili_jct`），会被 B 站以 -111 `csrf校验失败` 拒绝，导致 Web 版投币失败。  
 * 新版 web 端投币同样请求该接口，但会附带 `csrf`、`csrf_token`、`select_like` 等参数。  
 * 这里仅在 `XMLHttpRequest.send` 前补全缺失的参数，原请求的鉴权 cookie（withCredentials）与响应格式不变：  
 * 旧页面依赖响应中的 `code`/`message`，播单页还会读取 `data.like`（新版接口返回 `{ code, message, ttl, data: { like } }`）。
 */
export function coinHook() {
	xhrHook.ultra(COIN_ADD_URL, function (xhr, args) {
		if (String(args[0] || 'POST').toUpperCase() !== 'POST') return;
		const send = xhr.send;
		xhr.send = function (this: XMLHttpRequest, body?: Document | XMLHttpRequestBodyInit | null) {
			let next = body;
			try {
				if (typeof body === 'string' || body instanceof URLSearchParams) {
					const params = new URLSearchParams(body);
					if (!params.get('csrf')) {
						const csrf = getCookies().bili_jct || '';
						params.set('csrf', csrf);
						if (!params.get('csrf_token')) params.set('csrf_token', csrf);
					}
					if (!params.has('select_like')) params.set('select_like', '0');
					next = typeof body === 'string' ? params.toString() : params;
				}
			} catch (e) {
				debug.error('投币接口补全 csrf 失败', e);
			}
			return send.call(this, next);
		};
	});

	// 旧版页面用 copyright 字段计算可投枚数与是否投满，需要与现行 web 端规则保持一致
	jsonpHook('api.bilibili.com/x/web-interface/view/detail', undefined, res => normalizeCoinCopyrightResponse(res), false);
	jsonpHook('x/web-interface/view?', undefined, res => normalizeCoinCopyrightResponse(res), false);

	// 旧版“判断投币”接口（archive/coins JSONP）改为请求新版 web 端的 archive/relation
	jsonpHook.async(ARCHIVE_COINS_URL, undefined, async (url) => {
		const obj = urlObj(url);
		const query = new URLSearchParams();
		if (obj.aid !== undefined && obj.aid !== null && obj.aid !== '') query.set('aid', String(obj.aid));
		if (obj.bvid !== undefined && obj.bvid !== null && obj.bvid !== '') query.set('bvid', String(obj.bvid));
		try {
			const response = await fetch(`${ARCHIVE_RELATION_URL}?${query.toString()}`, { credentials: 'include' });
			const json = await response.json();
			if (json && json.code === 0) {
				return { code: 0, message: '0', ttl: 1, data: { multiply: Number(json.data?.coin) || 0 } };
			}
			throw new Error(json?.message || `HTTP ${response.status}`);
		} catch (e) {
			debug.warn('投币状态新接口请求失败，回退旧接口', e);
			// 回退：直接请求旧接口的 JSON（不含 JSONP 回调参数）
			const response = await fetch(`https://api.bilibili.com/x/web-interface/archive/coins?${query.toString()}`, { credentials: 'include' });
			return response.json();
		}
	}, false);
}