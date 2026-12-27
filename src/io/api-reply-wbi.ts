import { clearWbiKeyCache, wbiSignedQuery } from "../utils/wbi";

/** 新版评论列表请求参数 */
export interface ReplyWbiMainParams {
	/** 评论所属页面 id（视频为 aid） */
	oid: number | string;
	/** 评论类型（视频为 1） */
	type: number | string;
	/** 排序：2 时间 / 3 热度 */
	mode?: number;
	/** 游标分页 offset（首页为空字符串，下一页取上次响应的 cursor.pagination_reply.next_offset） */
	offset?: string;
	/** 跳转到指定评论 */
	seek_rpid?: number | string;
}

/** 评论接口请求选项 */
export interface ReplyRequestOptions {
	/**
	 * 登录态：`include` 携带 cookie（保留点赞、置顶等个性化状态）；未登录传 `omit`。
	 * 未登录时携带 cookie（含 buvid3）会被服务端限制为仅 3 条评论。
	 */
	credentials?: RequestCredentials;
}

/** 登录态请求被服务端按匿名限流（仅 3 条且 is_end）时，应能识别并回退到不带 cookie 的请求 */
function isTruncatedReply(json: any) {
	const data = json?.data;
	const replies = data?.replies;
	return json?.code === 0
		&& Array.isArray(replies)
		&& replies.length <= 3
		&& data?.cursor?.is_end === true
		&& Number(data?.cursor?.all_count || 0) > replies.length;
}

/**
 * 获取新版评论列表（WBI 签名接口 `GET /x/v2/reply/wbi/main`）。  
 * 未登录时若请求携带 cookie（含 `buvid3`），服务端只会返回 3 条评论；  
 * 这里与 beefreely 的做法一致：请求不携带任何 cookie（`credentials: 'omit'`），可获取完整评论列表（每页 20 条）。  
 * 返回接口原始 JSON；分页游标在 `data.cursor.pagination_reply.next_offset`。
 */
export async function apiReplyWbiMain(params: ReplyWbiMainParams, options?: ReplyRequestOptions): Promise<any> {
	const credentials: RequestCredentials = options?.credentials ?? 'omit';
	const request = async (cred: RequestCredentials) => {
		const query = await wbiSignedQuery({
			oid: params.oid,
			type: params.type,
			mode: params.mode ?? 3,
			pagination_str: JSON.stringify({ offset: params.offset ?? '' }),
			plat: 1,
			seek_rpid: params.seek_rpid ?? '',
			web_location: 1315875,
		});
		const response = await fetch(`https://api.bilibili.com/x/v2/reply/wbi/main?${query}`, { credentials: cred });
		return response.json();
	};
	let json = await request(credentials);
	// 签名失效时接口返回 code 0 + data.v_voucher：刷新密钥后重试一次
	if (json?.data?.v_voucher) {
		clearWbiKeyCache();
		json = await request(credentials);
	}
	// 登录态请求也可能被服务端按匿名限流只返回 3 条：改用不带 cookie 再取一次完整列表
	if (credentials !== 'omit' && isTruncatedReply(json)) {
		const fallback = await request('omit');
		if (fallback?.code === 0 && Array.isArray(fallback.data?.replies) && fallback.data.replies.length > (json?.data?.replies?.length || 0)) {
			json = fallback;
		}
	}
	return json;
}

/** 楼中楼评论列表请求参数（`GET /x/v2/reply/reply`） */
export interface ReplySubReplyParams {
	/** 评论所属页面 id（视频为 aid） */
	oid: number | string;
	/** 评论类型 */
	type: number | string;
	/** 根评论 rpid */
	root: number | string;
	/** 页码（从 1 开始） */
	pn: number;
	/** 每页条数，默认 10 */
	ps?: number;
}

/** 匿名带 cookie 时，服务端对 pn>=2 会返回 page.num=0、page.size=0、replies=[] 的空页 */
function isEmptySubReplyPage(json: any) {
	if (!json || json.code !== 0 || !json.data) return false;
	const page = json.data.page;
	const replies = json.data.replies;
	return !page || (Number(page.size) === 0 && (!Array.isArray(replies) || replies.length === 0));
}

/**
 * 获取楼中楼评论列表。  
 * 注意：匿名浏览器携带 cookie 请求 `/x/v2/reply/reply` 的 pn>1 时，服务端会返回空页导致旧组件把整块楼中楼清空；  
 * 因此未登录请求必须不带 cookie，登录态如遇空页则自动回退为不带 cookie 再取一次。
 */
export async function apiReplySubReply(params: ReplySubReplyParams, options?: ReplyRequestOptions): Promise<any> {
	const credentials: RequestCredentials = options?.credentials ?? 'omit';
	const query = new URLSearchParams({
		oid: String(params.oid),
		type: String(params.type),
		root: String(params.root),
		pn: String(params.pn),
		ps: String(params.ps ?? 10),
		jsonp: 'jsonp',
	}).toString();
	const request = async (cred: RequestCredentials) => {
		const response = await fetch(`https://api.bilibili.com/x/v2/reply/reply?${query}`, { credentials: cred });
		return response.json();
	};
	let json = await request(credentials);
	if (credentials !== 'omit' && isEmptySubReplyPage(json)) {
		const fallback = await request('omit');
		if (fallback?.code === 0 && !isEmptySubReplyPage(fallback)) json = fallback;
	}
	return json;
}