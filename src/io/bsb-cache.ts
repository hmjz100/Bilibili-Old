import { debug } from '../utils/debug';
import { SBTime } from './api-sponsorblock';

/** 空降片段缓存的存储键（扩展会话存储 / 用户脚本 GM 独立键） */
export const BSB_CACHE_KEY = 'bsbVideoCache';

/** 持久化的视频缓存条目 */
export interface BSBCacheEntry {
	/** 稿件 bvid */
	videoID: string;
	/** 该稿件的原始片段（含所有分P与分类） */
	segments: SBTime[];
	/** 过期时间戳 /ms */
	expired: number;
}

/** 存储操作超时：桥未响应时不能卡住片段请求 */
function withTimeout<T>(promise: Promise<T>, fallback: T, ms = 3000) {
	return new Promise<T>(resolve => {
		const timer = setTimeout(() => resolve(fallback), ms);
		promise.then(
			value => {
				clearTimeout(timer);
				resolve(value);
			},
			() => {
				clearTimeout(timer);
				resolve(fallback);
			}
		);
	});
}

/** 读取缓存；环境不支持会话存储时回退到普通 GM 存储 */
async function readCache(key: string, def: any) {
	const gm = <any>GM;
	if (typeof gm.getSessionValue === 'function') return gm.getSessionValue(key, def);
	return gm.getValue(key, def);
}

/** 写入缓存；环境不支持会话存储时回退到普通 GM 存储 */
async function writeCache(key: string, value: any) {
	const gm = <any>GM;
	if (typeof gm.setSessionValue === 'function') return gm.setSessionValue(key, value);
	return gm.setValue(key, value);
}

/**
 * 读取持久化缓存。  
 * 扩展使用 `chrome.storage.session`，用户脚本使用 GM 存储的独立键；  
 * 读取失败或数据损坏时返回空数组，不影响正常请求。
 */
export async function loadBSBCache(): Promise<BSBCacheEntry[]> {
	try {
		const raw = await withTimeout(readCache(BSB_CACHE_KEY, []), []);
		if (!Array.isArray(raw)) return [];
		const now = Date.now();
		return raw.filter((d): d is BSBCacheEntry =>
			!!d &&
			typeof d.videoID === 'string' &&
			Array.isArray(d.segments) &&
			Number(d.expired) > now
		);
	} catch (e) {
		debug.error('空降助手：读取片段缓存失败', e);
		return [];
	}
}

/** 写入持久化缓存 */
export async function saveBSBCache(entries: BSBCacheEntry[]) {
	try {
		await withTimeout(writeCache(BSB_CACHE_KEY, entries), undefined);
	} catch (e) {
		debug.error('空降助手：写入片段缓存失败', e);
	}
}

/** 清空持久化缓存 */
export async function clearBSBCache() {
	try {
		await withTimeout(writeCache(BSB_CACHE_KEY, []), undefined);
	} catch (e) {
		debug.debug('空降助手：清空片段缓存失败', e);
	}
}