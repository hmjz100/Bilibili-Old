import { apiReplySubReply, apiReplyWbiMain } from "../io/api-reply-wbi";
import { AV } from "../utils/av";
import { uid } from "../utils/conf/uid";
import { getCookies } from "../utils/cookie";
import { debug } from "../utils/debug";
import { addCss, addElement, loadScript } from "../utils/element";
import { urlObj } from "../utils/format/url";
import { jsonpHook } from "../utils/hook/node";
import { biliQuickLogin } from "./quickLogin";
import { toast } from "./toast";
import { PreviewImage } from "./ui/preview-image";

/** 评论组件暂存 */
let Feedback: any;
/** 加载翻页评论中 */
let loading = false;
/** 加载完成 */
let load = false;
/** 用于暂存页面事件 */
let events: Record<string, any> = {};

/** WBI 评论每页条数 */
const WBI_REPLY_PAGE_SIZE = 20;
/** 一条评论最多可附加的图片数 */
const COMMENT_PICTURE_LIMIT = 9;
/** 评论“图片”按钮图标（来自 https://icones.js.org Iconify 的 lucide:image） */
const COMMENT_PICTURE_ICON = '<svg class="comment-add-image-icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="18" x="3" y="3" rx="2" ry="2"></rect><circle cx="9" cy="9" r="2"></circle><path d="m21 15l-3.086-3.086a2 2 0 0 0-2.828 0L6 21"></path></svg>';
/** 评论输入框表情按钮右边的“图片”按钮 */
const COMMENT_PICTURE_BUTTON = `<div class="comment-add-image" title="添加图片（支持 JPG/PNG/GIF 动图）">${COMMENT_PICTURE_ICON}<span class="text">图片</span></div>`;

/**
 * 生成热度排序（mode=3）第 page 页的 WBI 游标 offset。  
 * 该接口返回的 next_offset（如 `CAEiAggC`）base64 解码后是 protobuf `{1: 1, 4: {1: page}}`，  
 * 可以直接按页码构造，用于数字翻页/跳页，无需逐页请求。
 */
function wbiHotPageOffset(page: number) {
	const varint: number[] = [];
	let n = page;
	do {
		let b = n & 127;
		n = Math.floor(n / 128);
		if (n) b |= 128;
		varint.push(b);
	} while (n);
	const inner = [8, ...varint];
	const bytes = [8, 1, 34, inner.length, ...inner];
	let binary = '';
	bytes.forEach(b => binary += String.fromCharCode(b));
	return btoa(binary);
}

/** 把 WBI 评论响应整理成旧分页组件需要的数据（补上 page 分页信息） */
function shapeWbiReplyResponse(res: any, page: number, pageSize: number, actualPage = page) {
	if (!res || res.code !== 0 || !res.data) return res;
	const data = res.data;
	const cursor = data.cursor || {};
	const total = Number(cursor.all_count ?? data.page?.count ?? 0) || 0;
	// is_end 提前出现（评论被过滤/删除）时收缩总页数，避免出现许多永远无内容的尾页
	const count = cursor.is_end ? Math.min(total, actualPage * pageSize) : total;
	return {
		...res,
		data: {
			...data,
			top: data.top || {},
			upper: data.upper || {},
			page: {
				acount: total,
				count,
				num: actualPage,
				rt_num: actualPage,
				size: pageSize
			}
		}
	};
}

/** 评论图片上传接口返回的图片信息 */
interface CommentPictureUpload {
	image_url: string;
	image_width: number;
	image_height: number;
	img_size: number;
}

/** 评论输入框里待发送的一张图片 */
interface CommentPictureItem {
	id: number;
	file: File;
	objectUrl: string;
	status: 'pending' | 'uploading' | 'done' | 'error';
	data?: CommentPictureUpload;
}

interface CommentPictureState {
	items: CommentPictureItem[];
}

/** 每个评论输入框（.comment-send）对应的待发送图片状态 */
const commentPictureStates = new WeakMap<Element, CommentPictureState>();
let commentPictureSeed = 0;

function getCommentPictureState(box: Element) {
	let state = commentPictureStates.get(box);
	if (!state) {
		state = { items: [] };
		commentPictureStates.set(box, state);
	}
	return state;
}

/** 渲染评论输入框里的图片缩略图/上传状态/移除按钮 */
function renderCommentPictures(box: Element) {
	const state = getCommentPictureState(box);
	const ta = box.querySelector<HTMLTextAreaElement>('textarea');
	const container = ta?.parentElement;
	if (!ta || !container) return;
	let preview = container.querySelector<HTMLElement>('.comment-picture-preview');
	if (!preview) {
		preview = document.createElement('div');
		preview.className = 'comment-picture-preview';
		ta.insertAdjacentElement('afterend', preview);
	}
	preview.innerHTML = '';
	for (const item of state.items) {
		const el = document.createElement('div');
		el.className = 'comment-picture-item' + (item.status === 'uploading' ? ' uploading' : item.status === 'error' ? ' error' : '');
		el.setAttribute('data-id', String(item.id));
		const img = document.createElement('img');
		img.src = item.objectUrl;
		img.alt = '';
		el.appendChild(img);
		if (item.status === 'uploading' || item.status === 'error') {
			const tip = document.createElement('span');
			tip.className = 'comment-picture-tip';
			tip.textContent = item.status === 'uploading' ? '上传中...' : '上传失败';
			el.appendChild(tip);
		}
		const remove = document.createElement('span');
		remove.className = 'comment-picture-remove';
		remove.title = '移除图片';
		remove.textContent = '×';
		el.appendChild(remove);
		preview.appendChild(el);
	}
}

/** 清空某个评论输入框里的图片并释放本地预览地址 */
function clearCommentPictures(box: Element) {
	const state = commentPictureStates.get(box);
	if (!state) return;
	state.items.forEach(item => URL.revokeObjectURL(item.objectUrl));
	state.items = [];
	renderCommentPictures(box);
}

/** 上传一张评论图片（支持 JPG/PNG/GIF 动图），返回与评论 pictures 字段兼容的信息 */
async function uploadCommentPicture(file: File): Promise<CommentPictureUpload> {
	const csrf = getCookies().bili_jct || '';
	if (!csrf) throw new Error('请先登录后发表评论');
	const fd = new FormData();
	fd.append('file_up', file, file.name || 'image');
	fd.append('category', 'daily');
	fd.append('biz', 'new_dyn');
	fd.append('csrf', csrf);
	const response = await fetch('https://api.bilibili.com/x/dynamic/feed/draw/upload_bfs', {
		method: 'POST',
		body: fd,
		credentials: 'include'
	});
	const json = await response.json();
	if (!json || json.code !== 0 || !json.data?.image_url) {
		throw new Error(json?.message || `上传失败（HTTP ${response.status}）`);
	}
	return json.data;
}

/** 点击发送后再上传尚未上传（或上次上传失败）的图片，并更新输入框中的状态 */
async function uploadPendingCommentPictures(box: Element, state: CommentPictureState) {
	const pending = state.items.filter(item => item.status === 'pending' || item.status === 'error');
	if (!pending.length) return;
	pending.forEach(item => {
		item.status = 'uploading';
		item.data = undefined;
	});
	renderCommentPictures(box);
	await Promise.all(pending.map(async item => {
		try {
			const data = await uploadCommentPicture(item.file);
			if (!state.items.includes(item)) return;
			item.data = data;
			item.status = 'done';
		} catch (e: any) {
			if (!state.items.includes(item)) return;
			item.status = 'error';
			debug.error('评论图片上传失败', e);
			toast.error('图片上传失败', e?.message || String(e));
		}
		if (state.items.includes(item)) renderCommentPictures(box);
	}));
}

/**
 * 发送带图评论：新版接口要求 multipart/form-data，`pictures` 为上传结果数组的 JSON 字符串；  
 * 图片上传走动态图片接口 `upload_bfs`（支持 gif），文本内容可以为空（只发图片）。
 */
async function sendCommentWithPictures(me: any, target: any, opt: any, cb: any, box: Element, state: CommentPictureState) {
	const $ = (<any>window).$;
	const $target = $(target);
	const btn = $target.find('.comment-submit');
	const ta = $target.find('textarea');
	if (btn.hasClass('disabled')) return;
	if (!state.items.length) return;
	// 点击发送后才真正上传图片
	if (state.items.some(item => item.status !== 'done' || !item.data)) {
		btn.text('上传中').addClass('disabled');
		await uploadPendingCommentPictures(box, state);
		if (state.items.some(item => item.status !== 'done' || !item.data)) {
			btn.text('发表评论').removeClass('disabled');
			return;
		}
	}
	const pictures = state.items.filter(item => item.status === 'done' && item.data).map(item => ({
		img_src: item.data!.image_url,
		img_width: item.data!.image_width,
		img_height: item.data!.image_height,
		img_size: item.data!.img_size
	}));
	if (!pictures.length) {
		btn.text('发表评论').removeClass('disabled');
		return;
	}
	const rawMsg = String(opt.msg ?? '');
	const mg = rawMsg.replace(/\　{5,}/g, '　　　').replace(/\n{3,}/g, '\n\n\n') || rawMsg;
	const message = (me.isSubReply ? (me.atMsg || '') : '') + mg;
	ta.parent().removeClass('error');
	btn.text('发送中').addClass('disabled');
	clearTimeout(me.timer);
	me.timer = setTimeout(() => {
		clearTimeout(me.timer);
		btn.text('发表评论').removeClass('disabled');
		toast.warning('当前网速不太给力哦，请尝试重新提交~');
	}, 5000);

	const csrf = getCookies().bili_jct || '';
	const fd = new FormData();
	const appendIf = (key: string, value: any) => {
		if (value === undefined || value === null || value === '' || value === 'undefined') return;
		fd.append(key, String(value));
	};
	appendIf('oid', me.oid);
	appendIf('type', me.pageType);
	appendIf('root', opt.rid);
	appendIf('parent', opt.pid);
	fd.append('message', message);
	fd.append('plat', String(opt.plat ?? 1));
	appendIf('code', opt.code);
	appendIf('code_v2', opt.code_v2);
	fd.append('ordering', me.sort === 2 ? 'heat' : 'time');
	fd.append('at_name_to_mid', '{}');
	fd.append('pictures', JSON.stringify(pictures));
	fd.append('has_vote_option', 'true');
	fd.append('gaia_source', 'main_web');
	fd.append('csrf', csrf);
	const url = `https://api.bilibili.com/x/v2/reply/add?csrf=${encodeURIComponent(csrf)}`;
	fetch(url, { method: 'POST', credentials: 'include', body: fd }).then(res => res.json()).then((data: any) => {
		clearTimeout(me.timer);
		btn.text('发表评论').removeClass('disabled');
		if (data && data.code === 0) {
			ta.val('');
			clearCommentPictures(box);
			toast.success(data.data?.success_toast || '发送成功');
			me._removeCaptcha?.();
			if (cb && data.data?.success_action === 0) {
				cb(data.data.rpid, data.data.reply);
			}
			if (me.dynamicRepost) {
				const checkbox = me.$root.find('.dynamic-repost-checkbox')[0];
				if (checkbox && checkbox.checked) {
					me.trigger('dynamicRepost', message, me.oid, me.userStatus.mid);
				}
			}
		} else {
			toast.error('评论发送失败', data?.message || '操作失败');
		}
	}).catch((e: any) => {
		clearTimeout(me.timer);
		btn.text('发表评论').removeClass('disabled');
		debug.error('发送带图评论失败', e);
		toast.error('评论发送失败', e?.message || String(e));
	});
}

export class Comment {
	/** 还原超链接标题 */
	static commentJumpUrlTitle = false;
	/** 显示评论图片 */
	static resolvePictures = true;
	/** 评论页数 */
	protected count = 0;
	constructor() {
		Feedback = undefined;
		loading = false;
		load = false;
		events = {};
		this.bbComment();
		this.initComment();
		this.BiliComments();
		this.jump();
	}
	/** 捕获评论组件 */
	protected bbComment() {
		Reflect.defineProperty(window, "bbComment", {
			configurable: true,
			set: v => {
				if (!v.prototype._createNickNameDom) {
					return loadScript("//s1.hdslb.com/bfs/seed/jinkela/commentpc/comment.min.js").then(() => {
						Array.from(document.styleSheets).forEach(d => {
							d.href && d.href.includes("comment") && (d.disabled = true);
						})
					})
				}
				Feedback = v;
				this.bbCommentModify();
				Reflect.defineProperty(window, "bbComment", { configurable: true, value: Feedback });
			},
			get: () => {
				return Feedback ? Feedback : class {
					constructor() {
						if (!loading) {
							loadScript("//s1.hdslb.com/bfs/seed/jinkela/commentpc/comment.min.js").then(() => {
								Array.from(document.styleSheets).forEach(d => {
									d.href && d.href.includes("comment") && (d.disabled = true);
								})
							});
							loading = true;
						}
						setTimeout(() => {
							let bbcomment = new (<any>window).bbComment(...arguments);
							bbcomment.events && (bbcomment.events = Object.assign(bbcomment.events, events));
						})
					}
					on(eventName: string, cb: Function) {
						// 旧版bbcomment未准备好时，临时储存其他脚本希望挂载在bbcomment上的事件（主要是moreLinkClick事件）
						if (!events[eventName]) {
							events[eventName] = [];
						}
						events[eventName].push(cb);
					}
				}
			}
		});
	}
	protected initComment() {
		const commentHander: any = {};
		Reflect.defineProperty(window, "initComment", {
			configurable: true,
			set: v => true,
			get: () => {
				if (load) {
					function initComment(tar: string, init: Record<"oid" | "pageType" | "userStatus" | 'jumpReplyId', any>) {
						commentHander.reset = function ({ oid }: any) {
							new Feedback(tar, oid, init.pageType, init.userStatus);
						}
						new Feedback(tar, init.oid, init.pageType, init.userStatus, init.jumpReplyId);
						return commentHander;
					}
					Reflect.defineProperty(window, "initComment", { configurable: true, value: initComment });
					// 出栈
					return initComment;
				}
				return function () {
					if (!loading) {
						loadScript(`//s1.hdslb.com/bfs/seed/jinkela/commentpc/comment.min.js`).then(() => {
							load = true;
						})
					}
					loading = true;
					setTimeout(() => (<any>window).initComment(...arguments), 100);
					return commentHander;
				}
			}
		});
	}

	protected BiliComments() {
		Reflect.defineProperty(self, 'BiliComments', {
			configurable: true,
			set: v => true,
			get: () => {
				return class extends EventTarget {

					$parent?: HTMLElement;

					constructor(private arg: IBiliComments) {
						super();
					}

					mount(parent: HTMLElement) {
						if (load) {
							this.$parent = parent;
							const [type, oid] = this.arg.params.split(",");
							new Feedback(parent, oid, type, undefined, this.arg.seekId);
							setTimeout(() => {
								this.dispatchEvent(new Event('inited'));
								this.dispatchEvent(new Event('expand'));
								// this.dispatchEvent(new Event('seek'));
							});
						} else {
							if (!loading) {
								loadScript(`//s1.hdslb.com/bfs/seed/jinkela/commentpc/comment.min.js`).then(() => {
									load = true;
								})
							}
							loading = true;
							setTimeout(() => this.mount(parent), 100);
						}
						return this;
					}

					dispatchAction({ type, args, callback }: any) {
						switch (type) {
							case 'reload': {
								const [type, oid] = args[0].params.split(",");
								this.$parent?.replaceChildren();
								new Feedback(this.$parent, oid, type, undefined, this.arg.seekId);
								callback?.();
								break;
							}
						}
					}
				}
			}
		});
	}

	/** 修复评论跳转 */
	private jump() {
		jsonpHook.async('x/v2/reply/jump?', undefined, async url => {
			const obj = urlObj(url);
			const json = await apiReplyWbiMain({
				oid: obj.oid,
				type: obj.type,
				mode: 3,
				offset: '',
				seek_rpid: obj.rpid
			}, { credentials: uid ? 'include' : 'omit' });
			const { config, control, cursor, replies, top, upper } = json.data;
			return {
				code: 0,
				data: {
					config,
					control,
					mode: cursor.mode ?? 3,
					page: { acount: cursor.all_count, count: cursor.all_count, num: 1, rt_num: 1, size: 20 },
					replies,
					support_mode: cursor.support_mode,
					top,
					upper
				},
				message: '0',
				ttl: 1
			}
		})
	}
	/** 修补评论组件 */
	protected bbCommentModify() {
		this.styleFix();
		this.initAbtest();
		this._renderBottomPagination();
		this._createListCon();
		this._createSubReplyItem();
		this._registerEvent();
		this._resolvePictures();
		this._newReplyCursor();
		this._newReplyPage();
		this._newSubReplyPage();
		this._commentPictures();
		Comment.commentJumpUrlTitle && this._resolveJump();
		this.quickLogin();
	}
	/**
	 * 免登录评论：旧版组件的游标接口使用写死的 WBI 密钥且携带 cookie（含 buvid3），
	 * 未登录时服务端只会返回 3 条评论。  
	 * 这里改为调用新版 WBI 评论接口 `/x/v2/reply/wbi/main`（动态密钥 + 不带 cookie），
	 * 复用旧组件在 `abtest.optimize` 模式下的渲染与滚动加载逻辑。
	 */
	protected _newReplyCursor() {
		Feedback.prototype._getReplyByCursor = function (this: any) {
			const me = this;
			const deferred = (<any>window).$.Deferred();
			const first = !me.next;
			if (first) me.__wbiOffset = '';
			const mode = me.sort === 0 ? 2 : 3;
			apiReplyWbiMain({
				oid: me.oid,
				type: me.pageType,
				mode,
				offset: first ? '' : (me.__wbiOffset || ''),
			}, { credentials: uid ? 'include' : 'omit' }).then((res: any) => {
				if (res && res.code === 0 && res.data && res.data.cursor) {
					me.__wbiOffset = res.data.cursor.pagination_reply?.next_offset || '';
				}
				deferred.resolve(res);
			}, (e: any) => {
				debug.error('获取新版评论失败', e);
				deferred.reject(e);
			});
			return deferred.promise();
		};
	}
	/**
	 * 新版 WBI 评论接口的数字分页实现。  
	 * 登录/未登录都走 `/x/v2/reply/wbi/main`：mode=3（热度）的游标 offset 可直接按页码构造；
	 * mode=2（时间）的 offset 含上一条评论信息，只能沿 next_offset 顺序取并缓存。
	 */
	protected _newReplyPage() {
		Feedback.prototype._getReplyByPage = function (this: any, p: number) {
			const me = this;
			const $ = (<any>window).$;
			const deferred = $.Deferred();
			const page = Math.max(1, Number(p) || 1);
			const mode = me.sort === 0 ? 2 : 3;
			const credentials: RequestCredentials = uid ? 'include' : 'omit';
			const seq = (me.__wbiReqSeq = (me.__wbiReqSeq || 0) + 1);

			const ensureCache = () => {
				if (!me.__wbiPageCache || me.__wbiPageCache.mode !== mode) {
					me.__wbiPageCache = { mode, pages: new Map<number, any>() };
				}
				return me.__wbiPageCache;
			};
			const isStale = () => seq !== me.__wbiReqSeq;
			const resolve = (res: any, actualPage = page) => {
				if (isStale()) return;
				deferred.resolve(shapeWbiReplyResponse(res, page, WBI_REPLY_PAGE_SIZE, actualPage));
			};
			const reject = (e: any) => {
				if (isStale()) return;
				debug.error('获取新版评论失败', e);
				deferred.reject(e);
			};

			(async () => {
				const cache = ensureCache();
				if (page === 1) {
					// 重新加载第 1 页时顺便丢弃旧缓存；大页码跳转会重新建立缓存
					cache.pages.clear();
					const res = await apiReplyWbiMain({ oid: me.oid, type: me.pageType, mode, offset: '' }, { credentials });
					if (!isStale() && res?.code === 0 && res.data) cache.pages.set(1, res);
					resolve(res);
					return;
				}
				if (cache.pages.has(page)) {
					resolve(cache.pages.get(page));
					return;
				}
				if (mode === 3) {
					// 热度排序：offset 可按页码直接构造，任意页可直达
					const res = await apiReplyWbiMain({ oid: me.oid, type: me.pageType, mode, offset: wbiHotPageOffset(page) }, { credentials });
					if (!isStale() && res?.code === 0 && res.data) cache.pages.set(page, res);
					resolve(res);
					return;
				}
				// 时间排序：从已缓存的最后一页（或第 1 页）开始，沿 next_offset 顺序补到目标页
				let start = 1;
				while (start <= page && cache.pages.has(start)) start++;
				let offset = start === 1 ? '' : (cache.pages.get(start - 1)?.data?.cursor?.pagination_reply?.next_offset || '');
				let lastRes: any;
				let lastPage = start - 1 || 1;
				for (let cur = start; cur <= page; cur++) {
					if (isStale()) return;
					const res = await apiReplyWbiMain({ oid: me.oid, type: me.pageType, mode, offset }, { credentials });
					if (isStale()) return;
					lastRes = res;
					lastPage = cur;
					if (res?.code !== 0 || !res.data) break;
					cache.pages.set(cur, res);
					const next = res.data.cursor?.pagination_reply?.next_offset || '';
					if (!next) break;
					offset = next;
				}
				resolve(lastRes, lastPage);
			})().catch(reject);
			return deferred.promise();
		};
	}
	/** 楼中楼翻页：匿名不用 JSONP（会带 cookie 导致 pn>=2 返回空页），改用 fetch 新版请求 */
	protected _newSubReplyPage() {
		Feedback.prototype._getSubReplyByPage = function (this: any, prid: number | string, p: number) {
			const me = this;
			const $ = (<any>window).$;
			const deferred = $.Deferred();
			apiReplySubReply({
				oid: me.oid,
				type: me.pageType,
				root: prid,
				pn: p,
				ps: 10
			}, { credentials: uid ? 'include' : 'omit' }).then((res: any) => {
				const page = res?.data?.page;
				// 旧组件的 _updateSubReplyByPage 收到空页会把整块楼中楼清空：这里直接 reject 保留原内容
				if (res?.code === 0 && page && Number(page.size) === 0 && Number(p) > 1) {
					debug.error('楼中楼翻页返回空页', res);
					deferred.reject(res);
					return;
				}
				deferred.resolve(res);
			}, (e: any) => {
				debug.error('获取楼中楼评论失败', e);
				deferred.reject(e);
			});
			return deferred.promise();
		};
	}
	/** 样式修补 */
	protected styleFix() {
		// 加高评论区操作按钮
		addCss(`.bb-comment .comment-list .list-item .info .btn-hover,.comment-bilibili-fold .comment-list .list-item .info .btn-hover{line-height:24px}`, "comment-btn-24pxH");
		// 不让楼中楼操作菜单在非hover状态时消失
		addCss(`.operation.btn-hide-re .opera-list{visibility:visible}`, "keep-operalist-visible");
		// 评论图片
		addCss('.image-exhibition{margin-top:8px;user-select:none}.image-exhibition .image-item-wrap{max-width:240px;display:flex;justify-content:center;position:relative;border-radius:4px;overflow:hidden;cursor:zoom-in}.image-exhibition .image-item-wrap.vertical{flex-direction:column}.image-exhibition .image-item-wrap.extra-long{justify-content:start}.image-exhibition .image-item-wrap img{width:100%}', 'image-exhibition');
	}
	/** 退出abtest，获取翻页评论区 */
	protected initAbtest() {
		Feedback.prototype.initAbtest = function () {

			this.abtest = {};
			// 统一走非 optimize 的数字分页路径：_getReplyByPage 已改为新版 WBI 评论接口
			this.abtest.optimize = false; //abtest.web_reply_list
			this._registerEvent();
			this.init();
			if (!document.querySelector('.b-head')) {
				// 补充评论总数节点
				const div = addElement('div', { class: `b-head` }, undefined, '<span class="b-head-t results"></span><span class="b-head-t">评论</span>');
				const com = document.querySelector<HTMLElement>('.bb-comment');
				com?.insertAdjacentElement('beforebegin', div);
				com?.parentElement?.classList.add('common');
				addCss('.b-head{font-size:18px;line-height:24px;color:#222;margin:0 0 20px}.b-head .results{margin-right:10px}', 'b-head');
			}
		};
	}
	/** 添加回小页码区 */
	protected _renderBottomPagination() {
		Feedback.prototype._renderBottomPagination = function (pageInfo: any) {
			if (this.noPage) {
				var isLastPage = pageInfo.count <= this.pageSize;
				var html = '';

				if (isLastPage) {
					html = '没有更多了～';
				} else {
					html = '<a class="more-link" href="javascript:">查看更多评论</a>';
				}

				this.$root.find('.bottom-page').addClass('center').html(html);
				return;
			}

			const count = Math.ceil(pageInfo.count / pageInfo.size);

			if (count > 1) {
				this.$root.find(".header-interaction").addClass("paging-box").paging({
					pageCount: count,
					current: pageInfo.num,
					backFn: (p: any) => {
						this.$root.trigger('replyPageChange', {
							p: p,
							isBottom: true
						});
						this.trigger('replyPageChange', {
							p: p,
							isBottom: true
						});
						this.currentPage = p;
					}
				})
				this.$root.find('.bottom-page').paging({
					pageCount: count,
					current: pageInfo.num,
					jump: true,
					smallSize: this.smallPager,
					backFn: (p: any) => {
						this.$root.trigger('replyPageChange', {
							p: p,
							isBottom: true
						});
						this.trigger('replyPageChange', {
							p: p,
							isBottom: true
						});
						this.currentPage = p;
					}
				});
			} else {
				this.$root.find(".header-page").html("");
				this.$root.find('.bottom-page').html('');
			}
		};
	}
	/** 顶层评论ip属地 */
	protected _createListCon() {
		Feedback.prototype._createListCon = function (item: any, i: any, pos: any) {
			//黑名单结构
			const blCon = this._parentBlacklistDom(item, i, pos); //正常结构

			const con = [
				'<div class="con ' + (pos == i ? 'no-border' : '') + '">',
				'<div class="user">' + this._createNickNameDom(item),
				this._createLevelLink(item),
				this._identity(item.mid, item.assist, item.member.fans_detail),
				this._createNameplate(item.member.nameplate) + this._createUserSailing(item) + '</div>',
				this._createMsgContent(item),
				Comment.resolvePictures && this._resolvePictures(item.content),
				this._createPerfectReply(item),
				'<div class="info">',
				item.floor ? '<span class="floor">#' + item.floor + "</span>" : "",
				this._createPlatformDom(item.content.plat),
				"<span class=\"time-location\">",
				"<span class=\"reply-time\">".concat(this._formateTime(item.ctime), "</span>"),
				item?.reply_control?.location ? `<span class="reply-location">${item?.reply_control?.location || ''}</span>` : '',
				"</span>",
				item.lottery_id ? '' : '<span class="like ' + (item.action == 1 ? 'liked' : '') + '"><i></i><span>' + (item.like ? item.like : '') + '</span></span>',
				item.lottery_id ? '' : '<span class="hate ' + (item.action == 2 ? 'hated' : '') + '"><i></i></span>', item.lottery_id ? '' : this._createReplyBtn(item.rcount),
				item.lottery_id && item.mid !== this.userStatus.mid ? '' : '<div class="operation more-operation"><div class="spot"></div><div class="opera-list"><ul>' + (this._canSetTop(item) ? '<li class="set-top">' + (item.isUpTop ? '取消置顶' : '设为置顶') + '</li>' : '') + (this._canBlackList(item.mid) ? '<li class="blacklist">加入黑名单</li>' : '') + (this._canReport(item.mid) ? '<li class="report">举报</li>' : '') + (this._canDel(item.mid) && !item.isTop ? '<li class="del" data-mid="' + item.mid + '">删除</li>' : '') + '</ul></div></div>',
				this._createLotteryContent(item.content),
				this._createVoteContent(item.content),
				this._createTags(item),
				'</div>', '<div class="reply-box">',
				this._createSubReplyList(item.replies, item.rcount, false, item.rpid, item.folder && item.folder.has_folded, item.reply_control),
				'</div>',
				'<div class="paging-box">',
				'</div>',
				'</div>'
			].join('');

			return item.state === this.blacklistCode ? blCon : con;
		};
	}
	/** 楼中楼评论ip属地 */
	protected _createSubReplyItem() {
		Feedback.prototype._createSubReplyItem = function (item: any, i: any) {
			if (item.invisible) {
				return '';
			}

			return [
				'<div class="reply-item reply-wrap" data-id="' + item.rpid + '" data-index="' + i + '">',
				this._createSubReplyUserFace(item),
				'<div class="reply-con">', '<div class="user">',
				this._createNickNameDom(item),
				this._createLevelLink(item),
				this._identity(item.mid, item.assist, item.member.fans_detail),
				this._createSubMsgContent(item),
				'</div>',
				'</div>',
				'<div class="info">',
				item.floor ? '<span class="floor">#' + item.floor + "</span>" : "",
				this._createPlatformDom(item.content.plat),
				"<span class=\"time-location\">",
				"<span class=\"reply-time\">".concat(this._formateTime(item.ctime), "</span>"),
				item?.reply_control?.location ? `<span class="reply-location">${item?.reply_control?.location || ''}</span>` : '',
				"</span>",
				'<span class="like ' + (item.action == 1 ? 'liked' : '') + '"><i></i><span>' + (item.like ? item.like : '') + '</span></span>',
				'<span class="hate ' + (item.action == 2 ? 'hated' : '') + '"><i></i></span>',
				'<span class="reply btn-hover">回复</span>',
				item.dialog != item.rpid ? '<span class="dialog btn-hover" dialog-id="' + item.dialog + '" data-id="' + item.rpid + '">查看对话</span>' : '',
				'<div class="operation btn-hover btn-hide-re"><div class="spot"></div><div class="opera-list"><ul>' + (this._canBlackList(item.mid) ? '<li class="blacklist">加入黑名单</li>' : '') + (this._canReport(item.mid) ? '<li class="report">举报</li>' : '') + (this._canDel(item.mid) ? '<li class="del" data-mid="' + item.mid + '">删除</li>' : '') + '</ul></div></div>',
				'</div>',
				'</div>'].join('');
		};
	}
	/** 楼中楼“查看对话按钮” & 让评论菜单可以通过再次点击按钮来关闭 */
	protected _registerEvent() {
		const _registerEvent: Function = Feedback.prototype._registerEvent;
		let previewImage: PreviewImage;
		Feedback.prototype._registerEvent = function (e: any) {
			_registerEvent.call(this, e);
			let n = this.$root;
			let $ = (<any>window).$;
			if (e) n = $(e);
			let l = this;
			// 楼中楼“查看对话按钮”
			n.on("click.dialog", ".dialog", function (this: any) {
				let clickTarget = this;
				clickTarget.innerHTML = "正在载入……";
				let rootid = clickTarget.parentNode.parentNode.parentNode.parentNode.parentNode.getAttribute("data-id"); // 楼中楼所属的父级评论的id
				let dialogid = clickTarget.getAttribute("dialog-id");
				let selfRpid = clickTarget.getAttribute("data-id");
				// 载入所需的样式
				addCss(`.comment-dialog .dialog{display:none!important}.comment-dialog > .comment-list{transform:translateY(-13px)}.comment-dialog{min-height:200px;max-height:70vh;overflow-y:auto}.comment-dialog-container{width:600px;z-index:100000;position:fixed;background:#fff;left:50%;top:50%;transform:translate(-50%,-50%);box-shadow:0 0 20px 3px #0000005c;border-radius:10px;padding:0 18px;opacity:1;transition:opacity 0.1s}.comment-dialog-container.hidden{opacity:0}`, "comment-dialog");
				let container = document.createElement("div");
				container.className = "comment-dialog-container hidden";
				// 为了利用已有的评论区样式、与样式的选择器匹配上，悬浮窗的dom树与评论区的相同
				container.innerHTML = `<div class="comment-dialog bb-comment"><div class="comment-list"><div class="list-item" data-id="${rootid}"><div class="con" style="border:none;margin:0;padding:0;"><div class="reply-box"></div></div></div></div></div>`;
				document.body.appendChild(container);
				let replyBox = container.getElementsByClassName("reply-box")[0];
				setTimeout(() => {
					let closeWindow = (e: Event) => {
						// 点击了悬浮窗以外区域则关闭窗口
						if (!container.contains(<HTMLElement>e.target) && e.target != container) {
							container.className = "comment-dialog-container hidden";
							setTimeout(() => container.remove(), 100);
							clickTarget.innerHTML = "查看对话"
							window.removeEventListener('click', closeWindow, false);
						}
					};
					window.addEventListener('click', closeWindow);
				}, 0);
				/**
				 * 从minFloor层开始，向后获取20条对话的数据
				 * @param  {number} minFloor 起始楼层
				 */
				function fetchDialog(minFloor: number) {
					// https://github.com/czp3009/bilibili-api/blob/master/src/main/kotlin/com/hiczp/bilibili/api/main/MainAPI.kt
					return $.ajax({
						url: "//api.bilibili.com/x/v2/reply/dialog/cursor",
						type: "GET",
						data: {
							type: l.pageType,
							oid: l.oid,
							root: rootid,
							dialog: dialogid,
							size: 20,
							min_floor: minFloor
						},
						xhrFields: { withCredentials: true }
					});
				}
				/**
				 * 修复当评论中含有大型表情图片时头像框的错位
				 * @see l._fixEmojiPosition
				 * @param  {HTMLElement} node
				 */
				function fixEmojiPosition(node: any) {
					node = $(node);
					node.find(".reply-item").each(function (_: any, n: any) {
						var t = $(n).find(".reply-face"),
							r = $(n).find(".user"),
							n = $(n).find(".name");
						t && r && n && (10 < n.offset().top - r.offset().top ? t.css("top", "32px") : t.css("top", "0"))
					});
				}
				fetchDialog(0).done((resp: any) => {
					if (resp.code == 0 && resp.data.replies && resp.data.replies.length > 0) {
						replyBox.innerHTML = l._createSubReplyList(resp.data.replies, resp.data.replies.length, true, rootid, null, false);
						l._registerEvent(container);
						container.className = "comment-dialog-container";
						fixEmojiPosition(replyBox);
						function nextPage(minFloor: number) {
							if (minFloor < resp.data.dialog.max_floor) {
								fetchDialog(minFloor + 1).done((resp: any) => {
									if (resp.code == 0 && resp.data.replies && resp.data.replies.length > 0) {
										replyBox.insertAdjacentHTML("beforeend", l._createSubReplyList(resp.data.replies, resp.data.replies.length, true, rootid, null, false));
										nextPage(resp.data.cursor.max_floor);
									}
								});
							} else {
								fixEmojiPosition(replyBox);
								// 高亮被查看上下文的评论
								(<HTMLElement>replyBox.querySelector(`div[data-id="${selfRpid}"]`)).style.cssText = `
							background: linear-gradient(45deg, rgba(115,108,231,0.13) 0%, rgba(0,161,214,0.13) 67%, rgba(0,212,255,0.13) 100%);
							border-radius: 15px;
							margin-right: 15px;`
							}
						}
						nextPage(resp.data.cursor.max_floor);
					}
				});
			})
			// 让评论菜单可以通过再次点击按钮来关闭
			n.off("click.operation", ".spot");
			n.on("click.operation", ".spot", function (this: any, e: any) {
				let operalist = this.parentNode.getElementsByClassName("opera-list")[0];
				if (l.lastClickOperation != this || (operalist && operalist.style.display == "none")) {
					$(".opera-list").hide(),
						$(this).siblings(".opera-list").show(),
						e.stopPropagation(),
						$(this).hasClass("more-operation") && (e = +$(this).parents(".reply-wrap:eq(0)").attr("data-id"));
					l.lastClickOperation = this;
				} else
					operalist && (operalist.style.display = "none");
			});
			// 显示图片预览
			n.on('click.image-exhibition', '.image-item-img', function (this: HTMLImageElement, e: MouseEvent) {
				const src = this.src;
				const srcs: string[] = [];
				this.parentElement?.parentElement?.querySelectorAll('img').forEach(d => {
					srcs.push(d.src);
				});
				srcs.length || (srcs.push(src));
				previewImage || (previewImage = new PreviewImage());
				previewImage.value(srcs, this.parentElement?.classList.contains('vertical'), srcs.indexOf(src));
			});
		}
	}
	protected _resolveJump() {
		Feedback.prototype._resolveJump = function (str: string, jumpUrl: Record<string, any>) {
			var jumpUrlSortKeyList = []; // 由于服务端无法判断超链接中的状态,如http:xxxx/av123,会解析成两个超链接,一个超链接,一个av123视频,如果先将av123渲染为超链接,则会导致显示异常,因此前端需排序处理,优先处理普通超链接的【这里转为数据做排序处理】

			for (var item in jumpUrl) {
				if (item.startsWith('http')) {
					jumpUrlSortKeyList.unshift(item);
				} else {
					jumpUrlSortKeyList.push(item);
				}
			}

			for (var _i = 0, _jumpUrlSortKeyList = jumpUrlSortKeyList; _i < _jumpUrlSortKeyList.length; _i++) {
				var jumpKey = _jumpUrlSortKeyList[_i];

				if (str.includes(jumpKey)) {
					var _jumpInfo$extra;

					var jumpInfo = jumpUrl[jumpKey];
					var img = jumpInfo.prefix_icon ? '<img src="' + jumpInfo.prefix_icon + '" class="jump-img"/>' : '';
					var content = jumpKey;

					if ((_jumpInfo$extra = jumpInfo.extra) !== null && _jumpInfo$extra !== void 0 && _jumpInfo$extra.is_word_search) {
						continue;
					} else {
						var url = jumpInfo.pc_url ? jumpInfo.pc_url : jumpKey.indexOf('http') === 0 ? jumpKey : this._createLinkById(jumpKey);
						var res = img + (jumpInfo.state === 0 ? '<a href="' + url + '" data-report="' + this.jumpReportIndex + '" class="comment-jump-url" target="_blank">' + content + '</a>' : content);
						var reg = new RegExp(jumpKey.replace(/\?/, '\\?'), 'ig');

						try {
							var regStr = jumpKey.replace(/\(/g, '\\(').replace(/\)/g, '\\)').replace(/\?/, '\\?');
							var reg = new RegExp(regStr, 'ig');
							str = str.replace(reg, res);
						} catch (e) { }
					}

					this.jumpReport[this.jumpReportIndex] = jumpInfo.click_report;
					this.jumpReportIndex++;
				}
			}

			return AV.fromStr(str);
		};
	}
	/** 评论图片 */
	protected _resolvePictures() {
		Feedback.prototype._resolvePictures = function (content: any) {
			const pictureList = [];
			if (content) {
				if (content.rich_text?.note?.images) {
					if (!content.pictures) {
						content.pictures = [];
						content.rich_text.note.images.forEach((d: any) => {
							content.pictures.push({
								img_src: d,
								click_url: content.rich_text.note.click_url
							})
						})
					}
				}
				if (content.rich_text?.note?.click_url && !content.message.includes(content.rich_text.note.click_url)) {
					pictureList.push(`<a href="${content.rich_text.note.click_url}" target="_blank" style="font-size: 14px;">${content.rich_text.note.click_url}</a>`);
				}
				if (content.pictures && content.pictures.length) {
					pictureList.push(`<div class="image-exhibition">`);
					content.pictures.forEach((d: any) => {
						const type = d.img_width >= d.img_height ? 'horizontal' : 'vertical';
						const extraLong = (d.img_width / d.img_height >= 3) || ((d.img_height / d.img_width >= 3))
						pictureList.push(
							'<div class="image-item-wrap ',
							type,
							`${extraLong ? 'extraLong' : ''}`,
							'"><img class="image-item-img" src="',
							d.img_src + '@.webp',
							`"></div>`
						)
					})
					pictureList.push(`</div>`);
				}
			}
			return pictureList.join('');
		}
	}
	/** 评论附加图片按钮、缩略图与 multipart 发送 */
	protected _commentPictures() {
		addCss([
			'.comment-add-image{padding:0;width:66px;height:24px;color:#99a2aa;border:1px solid #e5e9ef;border-radius:4px;position:relative;font-size:12px;text-align:center;line-height:23px;margin-left:6px;margin-top:3px;cursor:pointer;display:inline-block;box-shadow:0 1px 10px 0 rgba(106,115,133,.25)}',
			'.comment-add-image:hover{color:#6d757a}',
			'.comment-send.no-login .comment-add-image{background-color:#e5e9ef}',
			'.comment-add-image .comment-add-image-icon{display:inline-block;vertical-align:middle;line-height:1;width:16px;height:16px;margin-right:5px}',
			'.comment-add-image .text{display:inline-block;vertical-align:middle;line-height:1;font-size:12px !important}',
			'.comment-picture-preview{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;max-width:100%}',
			'.comment-picture-preview:empty{display:none}',
			'.comment-picture-item{position:relative;width:72px;height:72px;border:1px solid #e5e9ef;border-radius:4px;overflow:hidden;background:#f4f5f7;flex:0 0 auto}',
			'.comment-picture-item img{width:100%;height:100%;object-fit:cover;display:block}',
			'.comment-picture-item .comment-picture-remove{position:absolute;right:2px;top:2px;width:18px;height:18px;line-height:16px;text-align:center;border-radius:50%;background:rgba(0,0,0,.55);color:#fff;font-size:14px;cursor:pointer;z-index:1}',
			'.comment-picture-item .comment-picture-tip{position:absolute;left:0;right:0;bottom:0;background:rgba(0,0,0,.55);color:#fff;font-size:11px;line-height:20px;text-align:center}',
			'.comment-picture-item.uploading img{opacity:.45}',
			'.comment-picture-item.error{border-color:#e40c0c}',
			'.comment-picture-item.error .comment-picture-tip{background:#e40c0c}',
		].join(''), 'comment-picture');
		const proto = Feedback.prototype;
		if (proto.__blodCommentPictures) return;
		proto.__blodCommentPictures = true;
		const $ = (<any>window).$;
		const $doc = $(document);

		// 在评论输入框表情按钮的右侧插入“添加图片”按钮
		const originalCreateReplyBox = proto._createReplyBox;
		proto._createReplyBox = function (this: any, options: any) {
			const html = originalCreateReplyBox.call(this, options);
			if (typeof html !== 'string') return html;
			return html.replace(/(<div class="comment-emoji">[\s\S]*?<\/div>)/, (match: string) => match + COMMENT_PICTURE_BUTTON);
		};

		// 点击“添加图片”：创建/触发文件选择框
		$doc.off('click.commentPictures', '.comment-add-image').on('click.commentPictures', '.comment-add-image', function (this: HTMLElement, e: any) {
			e.preventDefault();
			e.stopPropagation();
			if (!uid) {
				toast.warning('请先登录后发表评论');
				return;
			}
			const box = $(this).closest('.comment-send')[0] as HTMLElement | undefined;
			if (!box) return;
			let input = box.querySelector<HTMLInputElement>('input.comment-image-file');
			if (!input) {
				const created = document.createElement('input');
				created.type = 'file';
				created.className = 'comment-image-file';
				created.accept = 'image/jpeg,image/png,image/gif,.jpg,.jpeg,.png,.gif';
				created.multiple = true;
				created.style.display = 'none';
				created.addEventListener('change', () => {
					const state = getCommentPictureState(box);
					const files = Array.from(created.files || []);
					created.value = '';
					if (!files.length) return;
					const remaining = COMMENT_PICTURE_LIMIT - state.items.length;
					if (remaining <= 0) {
						toast.warning(`最多添加 ${COMMENT_PICTURE_LIMIT} 张图片`);
						return;
					}
					if (files.length > remaining) {
						toast.warning(`最多添加 ${COMMENT_PICTURE_LIMIT} 张图片，已忽略多余的图片`);
					}
					for (const file of files.slice(0, remaining)) {
						if (!/^image\/(jpeg|png|gif)$/i.test(file.type) && !/\.(jpe?g|png|gif)$/i.test(file.name)) {
							toast.warning('仅支持 JPG、PNG、GIF 图片');
							continue;
						}
						const item: CommentPictureItem = {
							id: ++commentPictureSeed,
							file,
							objectUrl: URL.createObjectURL(file),
							status: 'pending'
						};
						state.items.push(item);
						renderCommentPictures(box);
					}
				});
				box.appendChild(created);
				input = created;
			}
			input.click();
		});

		// 移除待发送图片
		$doc.off('click.commentPictureRemove', '.comment-picture-remove').on('click.commentPictureRemove', '.comment-picture-remove', function (this: HTMLElement, e: any) {
			e.preventDefault();
			e.stopPropagation();
			const box = $(this).closest('.comment-send')[0] as HTMLElement | undefined;
			const itemEl = $(this).closest('.comment-picture-item')[0] as HTMLElement | undefined;
			if (!box || !itemEl) return;
			const state = getCommentPictureState(box);
			const id = Number(itemEl.getAttribute('data-id'));
			const index = state.items.findIndex(item => item.id === id);
			if (index < 0) return;
			const [removed] = state.items.splice(index, 1);
			if (removed) URL.revokeObjectURL(removed.objectUrl);
			renderCommentPictures(box);
		});

		// 发送：带图评论走 multipart；不带图的评论保持旧组件原逻辑
		const originalSendMsg = proto._sendMsg;
		proto._sendMsg = function (this: any, target: any, opt: any, cb: any) {
			const box = $(target).closest('.comment-send')[0] as HTMLElement | undefined;
			const state = box ? commentPictureStates.get(box) : undefined;
			if (!box || !state || !state.items.length) {
				return originalSendMsg.call(this, target, opt, cb);
			}
			return sendCommentWithPictures(this, target, opt, cb, box, state);
		};
	}
	/** 快速登录 */
	protected quickLogin() {
		Feedback.prototype.quickLogin = function () {
			biliQuickLogin();
		}
	}
}

interface IBiliComments {
	params: string;
	seekId?: number;
}