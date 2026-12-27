import svgBlind from "../svg/blind.svg";
import svgSponsorBlock from "../svg/sponsorblock.svg";
import svgDmset from "../svg/dmset.svg";
import svgDownload from "../svg/download.svg";
import svgGear from "../svg/gear.svg";
import svgFork from "../svg/fork.svg";
import svgLineChart from "../svg/linechart.svg";
import svgNet from "../svg/net.svg";
import svgNote from "../svg/note.svg";
import svgPalette from "../svg/palette.svg";
import svgPlay from "../svg/play.svg";
import svgStethoscope from "../svg/stethoscope.svg";
import svgWarn from "../svg/warn.svg";
import svgWrench from "../svg/wrench.svg";
import { propertyHook } from "../utils/hook/method";
import { poll } from "../utils/poll";
import { AccessKey } from "./accesskey";
import { BLOD } from "./bilibili-old";
import { Chain } from "./chain";
import { danmaku } from "./danmaku";
import { download } from "./download";
import { Aria2 } from "./download/aria2";
import { player } from "./player";
import { sponsorBlock } from "./sponsorblock";
import { toast } from "./toast";
import { alert } from "./ui/alert";
import { Desc } from "./ui/desc";
import { BilioldEntry } from "./ui/entry";
import { BiliOldInterface } from "./ui/interface";
import { SettingItem } from "./ui/item";
import { Menuitem } from "./ui/menu";
import { PushButton } from "./ui/utils/button";
import { CheckBoxs } from "./ui/utils/checkbox";
import { IInputAreaValue, InputArea } from "./ui/utils/input";
import { ISelectMenuValue, SelectMenu } from "./ui/utils/select";
import { ISliderBlockValue, SliderBlock } from "./ui/utils/slider";
import { SwitchButton } from "./ui/utils/switch";
import { user } from "./user";
import { userStatus } from "./userstatus";
import {
	UPOS_BACKUP, UPOS_BUILTIN_SERVERS, UPOS_LIST_SPEED, UPOS_NONE, UPOS_SMART, uposEnsureServers,
	uposGetServers, uposGetSpeedResult, uposIsBackupMode, uposIsSmartMode, uposNormalizeSettings,
	uposRefreshServers, uposResolveHost, uposTestSpeed
} from "./videolimit";
import {
	BSB_BUILTIN_SERVER, BSB_CATEGORIES, BSB_SERVER_LIST_URL, BSBVoteType, bsbEnsureServers, bsbGetServers,
	bsbGeneratePrivateID, bsbGetPrivateUserID, bsbGetPublicUserID, bsbGetUserInfo, bsbGetUsername,
	bsbNormalizePrivateID, bsbRefreshServers, bsbSetServers, bsbSetUsername, validateBSBServer
} from "../io/api-bsb";
import { SBCategoryOption, SBSourceType } from "../io/api-sponsorblock";
import { addElement } from "../utils/element";

/** 转义要拼进 HTML 的文本 */
function escapeHTMLText(value: string) {
	return value.replace(/[&<>"']/g, c => (<Record<string, string>>{
		'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
	})[c]);
}

/** 菜单项 */
export const Menus = {
	common: ['通用', svgWrench],
	rewrite: ['重写', svgNote],
	danmaku: ['弹幕', svgDmset],
	restore: ['修复', svgStethoscope],
	player: ['播放', svgPlay],
	sponsor: ['空降', svgSponsorBlock],
	style: ['样式', svgPalette],
	download: ['下载', svgDownload]
};
export class UI {
	protected entry = new BilioldEntry();
	protected interface = new BiliOldInterface();
	protected menuitem: Record<keyof typeof Menus, Menuitem> = <any>{};
	protected settingItem: Record<keyof typeof userStatus, SettingItem> = <any>{}
	/** 私人 ID 更新序号，避免异步计算公开 ID 时旧结果覆盖新结果 */
	protected bsbIdSeq = 0;
	/** 最近一次从服务器读取到的用户名 */
	protected bsbUsername = '';
	/** 用户名读取序号，避免并发读取时旧结果覆盖新结果 */
	protected bsbUsernameSeq = 0;
	constructor() {
		this.initMenu();
		this.initSettings();
		poll(() => document.readyState === 'complete', () => {
			this.entry.type = user.userStatus!.uiEntryType;
			document.body.appendChild(this.entry);
			this.updateCheck();
		}, 1e3, 0);
		this.entry.addEventListener('click', e => {
			this.show();
			e.stopPropagation();
		});

		if (_UserScript_) {
			GM.registerMenuCommand('设置', () => { this.show() });
		}
	}
	/** 检查播放器脚本更新 */
	protected async updateCheck() {
		if (_UserScript_ && user.userStatus!.bilibiliplayer && user.userStatus!.checkUpdate) {
			const version = await GM.getValue('biliPlayerCommit');
			if (version !== _PlayerCommit_) {
				player.loadplayer(true);
			}
		}
	}
	/** 初始化菜单 */
	protected initMenu() {
		Object.entries(Menus).forEach(d => {
			const menu = new Menuitem();
			this.menuitem[<'common'>d[0]] = menu;
			menu.init(d[1][0], d[1][1]);
			this.interface.addMenu(menu);
		});
	}
	/** 初始化设置项 */
	protected initSettings() {
		this.initSettingCommon();
		this.initSettingRewrite();
		this.initSettingStyle();
		this.initSettingRestore();
		this.initSettingPlayer();
		this.initSettingSponsor();
		this.initSettingDanmaku();
		this.initSettingDownload();
	}
	/** 通用设置 */
	protected initSettingCommon() {
		this.menuitem.common.addSetting([
			this.switch('development', '开发者模式', '暴露调试接口到控制台', svgWarn, v => {
				if (v) {
					propertyHook(window, 'BLOD', BLOD);
				} else {
					Reflect.deleteProperty(window, 'BLOD');
				}
			}, '暴露一个名为【BLOD】的对象到全局，你可以在浏览器控制台里使用内部的属性及方法进行调试。'),
			this.switch('disableReport', '数据上报', '禁止网页跟踪上报', svgLineChart),
			this.select('uiEntryType', '设置入口样式', {
				candidate: ['old', 'new']
			}, '浮动齿轮或者贴边隐藏', svgGear, v => this.entry.type = v, '【old】入口更具隐蔽性，鼠标移动到贴边位置才会浮现。【new】入口每次网页加载完成都会滚动浮现，隐藏会鼠标移动到对应位置便会浮现。'),
			this.button(<'toast'>'userStatus', '管理设置数据', () => {
				alert([
					'备份脚本设置或者恢复已备份的数据。',
					'当调整的选项过多时，备份一下是一个良好的主意，以免因为意外重复第二次操作。'
				], '备份还原', [
					{
						text: '默认',
						callback: () => user.restoreUserStatus()
					},
					{
						text: '导出',
						callback: () => user.outputUserStatus()
					},
					{
						text: '导入',
						callback: () => user.inputUserStatus()
					}
				])
			}, '备份/恢复', '管理', svgBlind),
			this.switch('bilibiliplayer', '重构播放器', '修复及增强', svgPlay, v => {
				if (v) this.updateCheck();
			}, '旧版播放器已于 2019-10-31T07:38:36.004Z 失去官方维护，为了旧版播放器长期可持续维护，作者使用 TypeScript 完全重构了旧版播放器。修复了旧版播放器出现异常或失效的功能（如无法获取 90 分钟以后的弹幕问题），移植了一些B站后续推出的功能（如互动视频、全景视频、杜比视界、杜比全景声、AV1 编码支持和 DRM 支持等）。能力有限无法做到 100% 复刻，如果您想体验原生的旧版播放器，可以禁用本功能。同时由于项目托管于 Github，国内部分网络环境可能访问不畅，初次启动播放器可能耗时较久，加载失败后也会回滚原生播放器。如果您的网络环境始终无法正常加载，也请禁用本功能或者前往反馈。'),
			this.select('cdn', 'CDN', {
				candidate: ['Github', 'jsdelivr']
			}, '更新外部资源', svgNet, undefined, '用于加载外部资源的CDN，一般而言 jsdelivr 比 GitHub 好些，然而部分网路环境可能二者都无法访问。')
		]);
		this.menuitem.common.addCard('toastr');
		this.menuitem.common.addSetting([
			this.switch(<'toast'>'toast.disabled', '禁用', '<a href="https://github.com/CodeSeven/toastr" target="_blank">toastr</a>', undefined, v => toast.disabled = v),
			this.switch(<'toast'>'toast.rtl', '镜像', '左右翻转', undefined, v => toast.rtl = v),
			this.select(<'toast'>'toast.position', '位置', {
				candidate: ['top-left', 'top-center', 'top-right', 'top-full-width', 'bottom-left', 'bottom-right', 'bottom-center', 'bottom-full-width']
			}, '相对屏幕', undefined, v => toast.position = <'top-right'>v),
			this.slider(<'toast'>'toast.delay', '时长', {
				min: 2,
				max: 60,
				precision: 58
			}, '单位：/秒', undefined, v => toast.delay = v),
			this.select(<'toast'>'toast.type', '类型', {
				candidate: ["info", "success", "warning", "error"],
				styles: {
					info: "color: #2F96B4",
					success: "color: #51A351",
					warning: "color: #F89406",
					error: "color: #BD362F"
				}
			}, '测试限定'),
			this.inputCustom(<'toast'>'toast.test', '测试', {
				candidate: ["Hello World!"]
			}, v => {
				try {
					toast.toast(user.userStatus!.toast.delay, (<any>user).userStatus!.toast.type, v);
				} catch (e) {
					toast.error('非常抱歉！发生了错误', e);
				}
			}, '请输入一句话~')
		], 1);
		this.menuitem.common.addCard('账户授权');
		this.menuitem.common.addSetting([
			this.input(<'accessKey'>'accessKey.token', 'token', {
				prop: { type: "text", readonly: "readonly" }
			}, 'access_key', undefined, undefined, '鉴权。效果等同于网页端的 cookie，B站服务器用以识别您的登录身份。本脚本只会在您本地保存鉴权，绝对不会泄露出去，唯一的例外是如果启用了【解除区域限制】功能并选择自定义服务器，则会向代理服务器发送鉴权，我们无法保证第三方服务器如何使用您的鉴权，所以万请自行必确认代理服务器的可信度，<strong>三思而后行</strong>！'),
			this.input(<'accessKey'>'accessKey.dateStr', '授权日期', {
				prop: { type: "text", readonly: "readonly" }
			}, '有效期一般为一个月', undefined, undefined, '脚本不会代为检查鉴权是否失效，请失效时自行重新授权。'),
			this.button(<'accessKey'>'accessKey.action', '进行授权', () => {
				new AccessKey();
			}, '授权脚本使用登录鉴权', '授权', svgWarn)
		], 2);
		if (_UserScript_) {
			this.menuitem.common.addSetting([
				this.switch('checkUpdate', '检查更新', '自动更新播放器', svgDownload, undefined, '启用【重构播放器】后，脚本会自动检查并更新播放器组件，但可能因为网络原因更新失败，出现反复更新->反复失败的问题。您可以禁用此功能，以继续使用【重构播放器】，等待网络环境改善后再尝试启用。')
			]);
		}
	}
	/** 重写设置 */
	protected initSettingRewrite() {
		this.menuitem.rewrite.addSetting([
			this.switch('av', 'av/BV', '恢复旧版 av 播放页'),
			this.switch('bangumi', 'bangumi', '恢复旧版 bangumi 页'),
			this.switch('watchlater', '稍后再看', '恢复旧版稍后再看'),
			this.switch('playlist', '播单', '恢复旧版播单页'),
			this.switch('index', '主页', '恢复旧版哔哩哔哩主页'),
			this.switch('player', '播放器', '替换其他未重写页面的播放器'),
			this.switch('read', '专栏', '恢复旧版专栏'),
			this.switch('ranking', '排行榜', '恢复旧版全站排行榜页'),
			this.switch('search', '搜索', '恢复旧版搜索页'),
			this.switch('album', '相簿', '恢复相簿页'),
			this.switch('channel', '分区主页', '恢复各分区主页')
		]);
	}
	/**
	 * 显示空降助手片段列表，可点赞/点踩
	 */
	protected async showBSBSegments() {
		let segments = sponsorBlock.segmentList;
		if (!segments.length) {
			// 尝试从服务器加载片段
			await sponsorBlock.actions.refresh();
			segments = sponsorBlock.segmentList;
			if (!segments.length) return alert('当前视频没有可用的空降片段数据。\n你可以自己标记并提交片段。', '空降片段');
		}
		// 使用 Shadow DOM 隔离样式，视觉风格与其它弹窗（popupbox）保持一致
		const box = document.createElement('div');
		const shadow = box.attachShadow({ mode: 'closed' });
		shadow.innerHTML = `<div class="box">
	<div class="contain">
		<div class="title">空降片段（${segments.length}）</div>
		<div class="list">${segments.map((d, i) => {
			const color = sponsorBlock.categoryColor(<any>d.category);
			const option = sponsorBlock.categoryOptionLabel(<any>d.category);
			const label = sponsorBlock.categoryLabel(<any>d.category);
			// 只标识自己是否投过票，不显示票数
			const voted = sponsorBlock.voteState(d);
			return `<div class="row" data-i="${i}">
				<span class="label" style="background:${color}">${label}</span>
				<span class="time">${sponsorBlock.timeCode(d.segment[0])} ~ ${sponsorBlock.timeCode(d.segment[1])}</span>
				<span class="option">${option}</span>
				${d.source === SBSourceType.Local ? '<span class="draft">草稿</span>' : `<span class="vote">
					<button type="button" data-vote="up" data-i="${i}" class="${voted === 1 ? 'voted-up' : ''}" title="${voted === 1 ? '已点赞' : '点赞'}">👍</button>
					<button type="button" data-vote="down" data-i="${i}" class="${voted === -1 ? 'voted-down' : ''}" title="${voted === -1 ? '已点踩' : '点踩'}">👎</button>
				</span>`}
			</div>`;
		}).join('')}</div>
	</div>
	<div class="fork"></div>
</div>
<style type="text/css">
	.box {
		top: 50%;
		left: 50%;
		transform: translateX(-50%) translateY(-50%);
		transition: 0.3s cubic-bezier(0.22, 0.61, 0.36, 1);
		padding: 12px;
		background-color: #fff;
		color: black;
		border-radius: 8px;
		box-shadow: 0 4px 12px 0 rgb(0 0 0 / 5%);
		border: 1px solid rgba(136, 136, 136, 0.13333);
		box-sizing: border-box;
		position: fixed;
		font-size: 13px;
		z-index: 11115;
		line-height: 14px;
		width: min(420px, 90vw);
		overflow: hidden;
	}
	.contain {
		display: flex;
		flex-direction: column;
		max-height: 80vh;
	}
	.fork {
		display: flex;
		align-items: center;
		justify-content: center;
		position: absolute;
		transform: scale(0.8);
		right: 10px;
		top: 10px;
		height: 20px;
		width: 20px;
		pointer-events: visible;
		cursor: pointer;
	}
	.fork:hover {
		border-radius: 50%;
		background-color: rgba(0, 0, 0, 10%);
	}
	.fork svg {
		width: 14px;
		height: 14px;
		fill: #999;
	}
	.fork:hover svg {
		fill: #333;
	}
	.title {
		font-weight: bold;
		text-align: center;
		padding: 0 28px 8px 0;
		margin-bottom: 6px;
		border-bottom: 1px solid rgba(0, 0, 0, 0.08);
	}
	.list {
		overflow: auto;
	}
	.row {
		display: flex;
		align-items: center;
		gap: 6px;
		padding: 6px 0;
		border-bottom: 1px solid rgba(0, 0, 0, 0.06);
		font-size: 12px;
	}
	.row:last-child {
		border-bottom: none;
	}
	.label {
		padding: 2px 8px;
		border-radius: 3px;
		color: #fff;
		font-weight: 600;
		font-size: 11px;
		white-space: nowrap;
		flex-shrink: 0;
	}
	.time {
		font-family: monospace;
		font-size: 11px;
		color: #666;
		white-space: nowrap;
		flex-shrink: 0;
	}
	.option {
		color: #999;
		font-size: 11px;
		white-space: nowrap;
		flex-shrink: 0;
	}
	.draft {
		padding: 1px 6px;
		border-radius: 2px;
		background: #f90;
		color: #fff;
		font-size: 10px;
		white-space: nowrap;
	}
	.vote {
		margin-left: auto;
		display: flex;
		gap: 4px;
	}
	.vote button {
		padding: 3px 8px;
		border: 0;
		border-radius: 3px;
		background: #f0f0f0;
		cursor: pointer;
		font-size: 11px;
		line-height: 1.4;
		transition: background 0.15s, color 0.15s;
		min-width: 28px;
	}
	.vote button:hover {
		background: #e0e0e0;
	}
	.vote button.voted-up {
		background: #00a1d6;
	}
	.vote button.voted-down {
		background: #f66;
	}
</style>`;
		const fork = shadow.querySelector('.fork');
		if (fork) fork.innerHTML = svgFork;
		const hide = () => {
			box.remove();
			document.removeEventListener('click', outside);
		};
		const outside = (e: Event) => {
			if (!box.contains(<Node>e.target)) hide();
		};
		fork?.addEventListener('click', hide);
		setTimeout(() => document.addEventListener('click', outside), 100);
		shadow.querySelector<HTMLElement>('.list')?.addEventListener('click', (e: Event) => {
			const btn = (<HTMLElement>e.target).closest('button');
			if (!btn) return;
			const i = Number(btn.dataset.i);
			const segment = segments[i];
			if (!segment) return;
			e.stopPropagation();
			sponsorBlock.voteSegment(segment, btn.dataset.vote === 'up' ? BSBVoteType.Up : BSBVoteType.Down);
		});
		document.body.appendChild(box);
	}
	/**
	 * 显示空降助手服务器管理，可添加 / 删除 / 修改 / 获取新服务器。  
	 * 服务器地址保存为完整接口前缀（如 `https://bsb.prts.cc/api/`），请求时按列表顺序自动回退。
	 */
	protected showBSBServers() {
		const box = document.createElement('div');
		const shadow = box.attachShadow({ mode: 'closed' });
		shadow.innerHTML = `<div class="box">
	<div class="contain">
		<div class="title">空降助手服务器</div>
		<div class="toolbar">
			<button type="button" class="add">添加</button>
			<button type="button" class="fetch">获取新</button>
			<span class="hint">自上而下依次尝试</span>
		</div>
		<div class="list"></div>
		<div class="editor" hidden>
			<input type="text" spellcheck="false" placeholder="https://example.com/api/">
			<div class="editor-btns">
				<button type="button" class="save">保存</button>
				<button type="button" class="cancel">取消</button>
			</div>
			<div class="tip">请手动输入完整前缀（含 <code>https://</code> 与 <code>/api/</code>），例如 <code>https://bsb.prts.cc/api/</code></div>
		</div>
		<div class="footer"></div>
	</div>
	<div class="fork"></div>
</div>
<style type="text/css">
	.box {
		top: 50%;
		left: 50%;
		transform: translateX(-50%) translateY(-50%);
		transition: 0.3s cubic-bezier(0.22, 0.61, 0.36, 1);
		padding: 12px;
		background-color: #fff;
		color: black;
		border-radius: 8px;
		box-shadow: 0 4px 12px 0 rgb(0 0 0 / 5%);
		border: 1px solid rgba(136, 136, 136, 0.13333);
		box-sizing: border-box;
		position: fixed;
		font-size: 13px;
		z-index: 11115;
		line-height: 14px;
		width: min(560px, 92vw);
		overflow: hidden;
	}
	.contain {
		display: flex;
		flex-direction: column;
		max-height: 80vh;
		gap: 8px;
	}
	.fork {
		display: flex;
		align-items: center;
		justify-content: center;
		position: absolute;
		transform: scale(0.8);
		right: 10px;
		top: 10px;
		height: 20px;
		width: 20px;
		pointer-events: visible;
		cursor: pointer;
	}
	.fork:hover {
		border-radius: 50%;
		background-color: rgba(0, 0, 0, 10%);
	}
	.fork svg {
		width: 14px;
		height: 14px;
		fill: #999;
	}
	.fork:hover svg {
		fill: #333;
	}
	.title {
		font-weight: bold;
		text-align: center;
		padding: 0 28px 8px 0;
		border-bottom: 1px solid rgba(0, 0, 0, 0.08);
	}
	.toolbar {
		display: flex;
		align-items: center;
		gap: 6px;
	}
	.toolbar button, .editor-btns button, .ops button {
		padding: 3px 8px;
		border: 0;
		border-radius: 3px;
		color: #000;
		background: #f0f0f0;
		cursor: pointer;
		font-size: 12px;
		line-height: 1.4;
		transition: background 0.15s;
	}
	.toolbar button:hover, .editor-btns button:hover, .ops button:hover {
		background: #e0e0e0;
	}
	.toolbar button:disabled, .ops button:disabled {
		opacity: .4;
		cursor: default;
	}
	.toolbar .add {
		background: #00a1d6;
		color: #fff;
	}
	.toolbar .add:hover {
		background: #00b4e6;
	}
	.hint {
		margin-left: auto;
		color: #999;
		font-size: 11px;
	}
	.list {
		overflow: auto;
		min-height: 40px;
	}
	.row {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 6px 0;
		border-bottom: 1px solid rgba(0, 0, 0, 0.06);
		font-size: 12px;
	}
	.row:last-child {
		border-bottom: none;
	}
	.idx {
		width: 18px;
		flex-shrink: 0;
		color: #999;
		text-align: right;
	}
	.url {
		flex: 1;
		min-width: 0;
		font-family: monospace;
		font-size: 11px;
		word-break: break-all;
	}
	.builtin {
		flex-shrink: 0;
		padding: 1px 6px;
		border-radius: 2px;
		background: #00a1d6;
		color: #fff;
		font-size: 10px;
	}
	.ops {
		display: flex;
		gap: 4px;
		flex-shrink: 0;
	}
	.ops button[data-act="del"]:hover {
		background: #f66;
		color: #fff;
	}
	.empty {
		padding: 16px 0;
		text-align: center;
		color: #999;
		font-size: 12px;
	}
	.editor {
		padding-top: 8px;
		border-top: 1px solid rgba(0, 0, 0, 0.08);
	}
	.editor[hidden] {
		display: none;
	}
	.editor input {
		box-sizing: border-box;
		width: 100%;
		padding: 5px 8px;
		border: 1px solid #ccc;
		border-radius: 4px;
		font-family: monospace;
		font-size: 12px;
		outline: none;
	}
	.editor input:focus {
		border-color: #00a1d6;
	}
	.editor-btns {
		display: flex;
		gap: 6px;
		margin-top: 6px;
	}
	.editor-btns .save {
		background: #00a1d6;
		color: #fff;
	}
	.editor-btns .save:hover {
		background: #00b4e6;
	}
	.tip {
		margin-top: 6px;
		color: #999;
		font-size: 11px;
		line-height: 1.5;
	}
	.footer {
		color: #999;
		font-size: 11px;
		line-height: 1.6;
		border-top: 1px solid rgba(0, 0, 0, 0.06);
		padding-top: 6px;
	}
	.footer code {
		color: #666;
	}
</style>`;
		const title = shadow.querySelector('.title') as HTMLDivElement;
		const list = shadow.querySelector('.list') as HTMLDivElement;
		const editor = shadow.querySelector('.editor') as HTMLDivElement;
		const input = shadow.querySelector('input') as HTMLInputElement;
		const addBtn = shadow.querySelector('.add') as HTMLButtonElement;
		const fetchBtn = shadow.querySelector('.fetch') as HTMLButtonElement;
		const saveBtn = shadow.querySelector('.save') as HTMLButtonElement;
		const cancelBtn = shadow.querySelector('.cancel') as HTMLButtonElement;
		const footer = shadow.querySelector('.footer') as HTMLDivElement;
		const fork = shadow.querySelector('.fork') as HTMLDivElement;
		/** 正在编辑的服务器下标，`-1` 表示新增，`null` 表示未编辑 */
		let editingIndex: number | null = null;
		/** 正在获取服务器列表 */
		let fetching = false;
		const escapeHTML = (value: string) => value.replace(/[&<>"']/g, c => (<Record<string, string>>{
			'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
		})[c]);
		const render = () => {
			const servers = bsbGetServers();
			title.textContent = `空降助手服务器（${servers.length}）`;
			list.innerHTML = servers.length ? servers.map((url, i) => `<div class="row" data-i="${i}">
				<span class="idx">${i + 1}</span>
				<span class="url" title="${escapeHTML(url)}">${escapeHTML(url)}</span>
				${url === BSB_BUILTIN_SERVER ? '<span class="builtin">内置</span>' : ''}
				<span class="ops">
					<button type="button" data-act="up" title="上移"${i === 0 ? ' disabled' : ''}>↑</button>
					<button type="button" data-act="down" title="下移"${i === servers.length - 1 ? ' disabled' : ''}>↓</button>
					<button type="button" data-act="edit">修改</button>
					<button type="button" data-act="del">删除</button>
				</span>
			</div>`).join('') : `<div class="empty">尚未配置服务器。将使用内置服务器 <code>${escapeHTML(BSB_BUILTIN_SERVER)}</code>。</div>`;
			editor.hidden = editingIndex === null;
			saveBtn.textContent = editingIndex === -1 ? '添加' : '保存';
			const updatedAt = Number(user.userStatus!.bsb.serversUpdatedAt) || 0;
			footer.innerHTML = `首次配置会从<a href="${BSB_SERVER_LIST_URL}" target="_blank">社区服务器列表</a>获取地址。${updatedAt ? `列表最近更新：${new Date(updatedAt).toLocaleString()}` : '列表尚未从社区更新。'}`;
		};
		const cancel = () => {
			editingIndex = null;
			render();
		};
		/** 保存服务器列表并让当前稿件按新服务器重新获取数据 */
		const persist = (servers: string[]) => {
			bsbSetServers(servers);
			sponsorBlock.applyServersChange();
		};
		const apply = () => {
			const value = validateBSBServer(input.value);
			if (!value) {
				toast.error('服务器地址无效', '请手动输入完整前缀，例如 https://example.com/api/');
				input.focus();
				return;
			}
			const servers = bsbGetServers();
			if (servers.some((d, i) => d === value && i !== editingIndex)) {
				toast.warning('该服务器已在列表中');
				return;
			}
			const adding = editingIndex === -1;
			if (adding) servers.push(value);
			else if (editingIndex !== null) servers[editingIndex] = value;
			persist(servers);
			editingIndex = null;
			render();
			toast.success(adding ? '已添加服务器' : '已保存服务器地址');
		};
		addBtn.addEventListener('click', () => {
			editingIndex = -1;
			input.value = '';
			render();
			input.focus();
		});
		saveBtn.addEventListener('click', apply);
		cancelBtn.addEventListener('click', cancel);
		input.addEventListener('keydown', (e: KeyboardEvent) => {
			// 中文输入法确认候选词时也会触发 Enter，不能当作提交
			if (e.isComposing) return;
			if (e.key === 'Enter') {
				e.preventDefault();
				apply();
			} else if (e.key === 'Escape') {
				e.preventDefault();
				cancel();
			}
		});
		list.addEventListener('click', (e: Event) => {
			const btn = (<HTMLElement>e.target).closest('button');
			if (!btn) return;
			const row = btn.closest('.row') as HTMLElement | null;
			const index = Number(row?.dataset.i);
			const servers = bsbGetServers();
			if (!Number.isInteger(index) || index < 0 || index >= servers.length) return;
			const swap = (a: number, b: number) => {
				const temp = servers[a];
				servers[a] = servers[b];
				servers[b] = temp;
			};
			switch (btn.dataset.act) {
				case 'edit':
					editingIndex = index;
					input.value = servers[index];
					render();
					input.focus();
					input.select();
					break;
				case 'del':
					servers.splice(index, 1);
					persist(servers);
					if (editingIndex === index) editingIndex = null;
					else if (editingIndex !== null && editingIndex > index) editingIndex--;
					render();
					toast.success('已删除服务器');
					break;
				case 'up':
					if (index > 0) {
						swap(index, index - 1);
						persist(servers);
						if (editingIndex === index) editingIndex = index - 1;
						else if (editingIndex === index - 1) editingIndex = index;
						render();
					}
					break;
				case 'down':
					if (index < servers.length - 1) {
						swap(index, index + 1);
						persist(servers);
						if (editingIndex === index) editingIndex = index + 1;
						else if (editingIndex === index + 1) editingIndex = index;
						render();
					}
					break;
				default:
					break;
			}
		});
		fetchBtn.addEventListener('click', async () => {
			if (fetching) return;
			fetching = true;
			fetchBtn.disabled = true;
			const text = fetchBtn.textContent;
			fetchBtn.textContent = '获取中…';
			try {
				const { added, total } = await bsbRefreshServers();
				sponsorBlock.applyServersChange();
				render();
				toast.success(`已获取服务器列表：新增 ${added} 个，共 ${total} 个`);
			} catch (e) {
				toast.error('获取服务器列表失败！', e);
			} finally {
				fetching = false;
				fetchBtn.disabled = false;
				fetchBtn.textContent = text;
			}
		});
		const hide = () => {
			box.remove();
			document.removeEventListener('click', outside);
		};
		const outside = (e: Event) => {
			if (!box.contains(<Node>e.target)) hide();
		};
		fork.innerHTML = svgFork;
		fork.addEventListener('click', hide);
		// 弹窗可能在 100ms 内被关闭，届时不要再挂载外部点击监听
		setTimeout(() => {
			document.body.contains(box) && document.addEventListener('click', outside);
		}, 100);
		document.body.appendChild(box);
		render();
		// 首次打开且尚未初始化：后台拉取社区列表，完成后刷新界面
		if (!user.userStatus!.bsb.serversInitialized) {
			bsbEnsureServers().then(() => {
				render();
				if (user.userStatus!.bsb.serversInitialized) sponsorBlock.applyServersChange();
			});
		}
	}
	/**
	 * 显示替换 UPOS 服务器页面：为各类视频选择服务器，并支持从 cdn.json【深圳】列表拉取合并新服务器与测速。  
	 * 页面风格与【空降助手】服务器设置一致：顶部为设置项，下方为服务器列表（显示地址与服务商标签，并按测速结果实时排序）。
	 */
	protected showUposServers() {
		// 打开页面时再校验一次：对不上当前选项的旧值/无效值直接重置为默认
		uposNormalizeSettings();
		const box = document.createElement('div');
		const shadow = box.attachShadow({ mode: 'closed' });
		shadow.innerHTML = `<div class="box">
	<div class="contain">
		<div class="title">替换 UPOS 服务器</div>
		<div class="scenarios">
			<label class="scenario"><span>泰区</span><select data-key="th"></select></label>
			<label class="scenario"><span>港澳台</span><select data-key="gat"></select></label>
			<label class="scenario"><span>一般视频</span><select data-key="nor"></select></label>
			<label class="scenario"><span>下载</span><select data-key="download"></select></label>
		</div>
		<div class="toolbar">
			<button type="button" class="refresh">获取新</button>
			<button type="button" class="speed-all">全部测速</button>
			<span class="hint">点击【测速】测试服务器</span>
		</div>
		<div class="list"></div>
		<div class="footer"></div>
	</div>
	<div class="fork"></div>
</div>
<style type="text/css">
	.box {
		top: 50%;
		left: 50%;
		transform: translateX(-50%) translateY(-50%);
		transition: 0.3s cubic-bezier(0.22, 0.61, 0.36, 1);
		padding: 12px;
		background-color: #fff;
		color: black;
		border-radius: 8px;
		box-shadow: 0 4px 12px 0 rgb(0 0 0 / 5%);
		border: 1px solid rgba(136, 136, 136, 0.13333);
		box-sizing: border-box;
		position: fixed;
		font-size: 13px;
		z-index: 11115;
		line-height: 14px;
		width: min(560px, 92vw);
		overflow: hidden;
	}
	.contain {
		display: flex;
		flex-direction: column;
		max-height: 80vh;
		gap: 8px;
	}
	.fork {
		display: flex;
		align-items: center;
		justify-content: center;
		position: absolute;
		transform: scale(0.8);
		right: 10px;
		top: 10px;
		height: 20px;
		width: 20px;
		cursor: pointer;
	}
	.fork:hover {
		border-radius: 50%;
		background-color: rgba(0, 0, 0, 10%);
	}
	.fork svg {
		width: 14px;
		height: 14px;
		fill: #999;
	}
	.fork:hover svg {
		fill: #333;
	}
	.title {
		font-weight: bold;
		text-align: center;
		padding: 0 28px 8px 0;
		border-bottom: 1px solid rgba(0, 0, 0, 0.08);
	}
	.scenarios {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 6px 12px;
	}
	.scenario {
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: 12px;
	}
	.scenario > span {
		flex: 0 0 auto;
		color: #555;
	}
	.scenario select {
		flex: 1;
		min-width: 0;
		padding: 3px 4px;
		border: 1px solid #ccc;
		border-radius: 3px;
		font-size: 11px;
		background: #fff;
		color: #000;
		outline: none;
	}
	.scenario select:focus {
		border-color: #00a1d6;
	}
	.toolbar {
		display: flex;
		align-items: center;
		gap: 6px;
	}
	.toolbar button, .row button {
		padding: 3px 8px;
		border: 0;
		border-radius: 3px;
		color: #000;
		background: #f0f0f0;
		cursor: pointer;
		font-size: 12px;
		line-height: 1.4;
		transition: background 0.15s;
	}
	.toolbar button:hover, .row button:hover {
		background: #e0e0e0;
	}
	.toolbar button:disabled, .row button:disabled {
		opacity: .4;
		cursor: default;
	}
	.toolbar .refresh {
		background: #00a1d6;
		color: #fff;
	}
	.toolbar .refresh:hover {
		background: #00b4e6;
	}
	.hint {
		margin-left: auto;
		color: #999;
		font-size: 11px;
	}
	.list {
		overflow: auto;
		min-height: 40px;
	}
	.row {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 6px 0;
		border-bottom: 1px solid rgba(0, 0, 0, 0.06);
		font-size: 12px;
	}
	.row:last-child {
		border-bottom: none;
	}
	.idx {
		width: 18px;
		flex-shrink: 0;
		color: #999;
		text-align: right;
	}
	.url {
		flex: 1;
		min-width: 0;
		font-family: monospace;
		font-size: 11px;
		word-break: break-all;
	}
	.provider {
		flex-shrink: 0;
		padding: 1px 6px;
		border-radius: 2px;
		background: #00a1d6;
		color: #fff;
		font-size: 10px;
		white-space: nowrap;
	}
	.speed {
		flex: 0 0 auto;
		max-width: 160px;
		color: #666;
		font-size: 11px;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.row button {
		flex-shrink: 0;
	}
	.empty {
		padding: 16px 0;
		text-align: center;
		color: #999;
		font-size: 12px;
	}
	.footer {
		color: #999;
		font-size: 11px;
		line-height: 1.6;
		border-top: 1px solid rgba(0, 0, 0, 0.06);
		padding-top: 6px;
	}
	.footer a {
		color: #00a1d6;
	}
</style>`;
		const title = shadow.querySelector('.title') as HTMLDivElement;
		const list = shadow.querySelector('.list') as HTMLDivElement;
		const footer = shadow.querySelector('.footer') as HTMLDivElement;
		const refreshBtn = shadow.querySelector('.refresh') as HTMLButtonElement;
		const speedAllBtn = shadow.querySelector('.speed-all') as HTMLButtonElement;
		const fork = shadow.querySelector('.fork') as HTMLDivElement;
		const selects = Array.from(shadow.querySelectorAll('select')) as HTMLSelectElement[];
		let fetching = false;
		let speedAllRunning = false;
		const escapeHTML = (value: string) => value.replace(/[&<>"']/g, c => (<Record<string, string>>{
			'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
		})[c]);
		/** 测速结果的展示文本 */
		const speedText = (host: string) => {
			const r = uposGetSpeedResult(host);
			if (!r) return '—';
			if (r.status === 'testing') return '测速中…';
			if (r.status === 'error') return `失败：${r.error || '未知错误'}`;
			const ms = r.time ? ` · ${r.time}ms` : '';
			if (r.speed !== undefined) {
				return `${r.speed >= 1024 ? `${(r.speed / 1024).toFixed(2)} MB/s` : `${r.speed.toFixed(0)} KB/s`}${ms}`;
			}
			return `${r.time ?? 0}ms`;
		};
		/** 更新单个服务器行的测速结果（不重绘整个列表） */
		const updateSpeedCell = (host: string) => {
			const row = Array.from(list.querySelectorAll<HTMLElement>('.row')).find(d => d.dataset.host === host);
			const cell = row?.querySelector<HTMLElement>('.speed');
			if (!cell) return;
			const r = uposGetSpeedResult(host);
			cell.textContent = speedText(host);
			cell.title = r && r.status === 'error' ? (r.error || '') : '';
		};
		/** 按测速结果排序：成功的在前（有速度按速度降序，否则按延迟升序），未测/测速中保持原顺序，失败置后 */
		const getSortedServers = () => {
			return uposGetServers()
				.map((server, index) => ({ server, index }))
				.sort((a, b) => {
					const ra = uposGetSpeedResult(a.server.host);
					const rb = uposGetSpeedResult(b.server.host);
					const rank = (r: typeof ra) => !r || r.status === 'testing' ? 1 : r.status === 'error' ? 2 : 0;
					const ka = rank(ra), kb = rank(rb);
					if (ka !== kb) return ka - kb;
					if (ka === 0 && ra && rb) {
						const sa = typeof ra.speed === 'number' ? ra.speed : -1;
						const sb = typeof rb.speed === 'number' ? rb.speed : -1;
						if (sa !== sb) return sb - sa;
						const ta = typeof ra.time === 'number' ? ra.time : Infinity;
						const tb = typeof rb.time === 'number' ? rb.time : Infinity;
						if (ta !== tb) return ta - tb;
					}
					return a.index - b.index;
				})
				.map(d => d.server);
		};
		/** 按最新测速结果原地重排列表行（保留按钮状态与滚动位置） */
		const reorderList = () => {
			const servers = getSortedServers();
			const rows = new Map<string, HTMLElement>();
			list.querySelectorAll<HTMLElement>('.row').forEach(row => {
				if (row.dataset.host) rows.set(row.dataset.host, row);
			});
			servers.forEach((server, index) => {
				const row = rows.get(server.host);
				if (!row) return;
				const idx = row.querySelector<HTMLElement>('.idx');
				if (idx) idx.textContent = String(index + 1);
				list.appendChild(row);
			});
		};
		/** 渲染四类视频的服务器选择框 */
		const renderScenarios = () => {
			const status = user.userStatus!.uposReplace;
			const hosts = getSortedServers().map(d => d.host);
			selects.forEach(select => {
				const key = select.dataset.key as 'th' | 'gat' | 'nor' | 'download';
				// 泰区限制视频必须选择服务器替换（沿用原有行为），其余类型允许不替换、列表测速、智能（从视频地址）或备用（从视频地址）
				const allowNone = key !== 'th';
				const saved = status[key];
				const resolved = uposResolveHost(saved);
				let current: string;
				if (allowNone) {
					if (uposIsBackupMode(saved)) current = UPOS_BACKUP;
					else if (uposIsSmartMode(saved)) current = UPOS_SMART;
					else if (saved === UPOS_LIST_SPEED) current = UPOS_LIST_SPEED;
					else current = resolved && hosts.indexOf(resolved) >= 0 ? resolved : UPOS_NONE;
				} else {
					current = resolved && hosts.indexOf(resolved) >= 0 ? resolved : (hosts[0] || '');
				}
				const options = allowNone ? [UPOS_NONE, UPOS_LIST_SPEED, UPOS_SMART, UPOS_BACKUP].concat(hosts) : hosts;
				select.innerHTML = options.map(d => `<option value="${escapeHTML(d)}">${escapeHTML(d)}</option>`).join('');
				select.value = options.indexOf(current) >= 0 ? current : (options[0] || '');
			});
		};
		/** 渲染服务器列表（展示服务器地址 + 服务商标签，并按测速结果实时排序） */
		const renderList = () => {
			const servers = getSortedServers();
			title.textContent = `替换 UPOS 服务器（${servers.length}）`;
			list.innerHTML = servers.length ? servers.map((d, i) => `<div class="row" data-host="${escapeHTML(d.host)}">
				<span class="idx">${i + 1}</span>
				<span class="url" title="${escapeHTML(d.host)}">${escapeHTML(d.host)}</span>
				${d.provider ? `<span class="provider">${escapeHTML(d.provider)}</span>` : ''}
				<span class="speed">${escapeHTML(speedText(d.host))}</span>
				<button type="button" data-act="test">测速</button>
			</div>`).join('') : `<div class="empty">暂无服务器</div>`;
		};
		/** 渲染底部说明与更新时间 */
		const renderFooter = () => {
			const status = user.userStatus!.uposReplace;
			const total = uposGetServers().length;
			const builtin = UPOS_BUILTIN_SERVERS.length;
			const updatedAt = Number(status.serversUpdatedAt) || 0;
			footer.innerHTML = `内置 ${builtin} 个已收集的 UPOS 服务器；已从<a href="https://github.com/Kanda-Akihito-Kun/ccb/blob/main/data/cdn.json" target="_blank">cdn.json</a>合并新增 ${Math.max(0, total - builtin)} 个（只取【深圳】列表中的 upos-sz- 源）。${updatedAt ? `列表最近更新：${new Date(updatedAt).toLocaleString()}` : '列表尚未从 cdn.json 更新。'}<br>标签只按 upos-sz-mirror[xx] 的 xx 硬编码显示服务商名称，其他地址不显示标签；列表会按测速结果实时排序。测速会用当前视频的媒体地址替换主机后请求一段数据（无可用视频源时只测延迟）。`;
		};
		const renderAll = () => {
			renderScenarios();
			renderList();
			renderFooter();
		};
		/** 测速并在开始/结束时立即更新结果文本与排序 */
		const runTest = async (host: string) => {
			const task = uposTestSpeed(host);
			// uposTestSpeed 在第一个 await 前会同步写入 testing 状态
			updateSpeedCell(host);
			reorderList();
			renderScenarios();
			await task;
			updateSpeedCell(host);
			reorderList();
			renderScenarios();
		};
		/** 对列表中的所有服务器测速（限制并发数） */
		const testAll = async () => {
			if (speedAllRunning) return;
			speedAllRunning = true;
			speedAllBtn.disabled = true;
			speedAllBtn.textContent = '测速中…';
			const queue = uposGetServers().map(d => d.host);
			const workers = Array.from({ length: Math.min(6, queue.length) }, async () => {
				while (queue.length) {
					const host = queue.shift()!;
					await runTest(host);
				}
			});
			try {
				await Promise.all(workers);
			} finally {
				speedAllRunning = false;
				speedAllBtn.disabled = false;
				speedAllBtn.textContent = '全部测速';
			}
		};
		selects.forEach(select => {
			select.addEventListener('change', () => {
				const key = select.dataset.key as 'th' | 'gat' | 'nor' | 'download';
				user.userStatus!.uposReplace[key] = select.value;
			});
		});
		list.addEventListener('click', async (e: Event) => {
			const btn = (<HTMLElement>e.target).closest('button');
			if (!btn || btn.dataset.act !== 'test') return;
			const row = btn.closest('.row') as HTMLElement | null;
			const host = row?.dataset.host;
			if (!host) return;
			btn.disabled = true;
			try {
				await runTest(host);
			} finally {
				btn.disabled = false;
			}
		});
		refreshBtn.addEventListener('click', async () => {
			if (fetching) return;
			fetching = true;
			refreshBtn.disabled = true;
			const text = refreshBtn.textContent;
			refreshBtn.textContent = '获取中…';
			try {
				const { added, total } = await uposRefreshServers();
				renderAll();
				toast.success(`已获取服务器列表：新增 ${added} 个，共 ${total} 个`);
			} catch (e) {
				toast.error('获取服务器列表失败！', e);
				renderAll();
			} finally {
				fetching = false;
				refreshBtn.disabled = false;
				refreshBtn.textContent = text;
			}
		});
		speedAllBtn.addEventListener('click', () => { testAll(); });
		const hide = () => {
			box.remove();
			document.removeEventListener('click', outside);
		};
		const outside = (e: Event) => {
			if (!box.contains(<Node>e.target)) hide();
		};
		fork.innerHTML = svgFork;
		fork.addEventListener('click', hide);
		// 弹窗可能在 100ms 内被关闭，届时不要再挂载外部点击监听
		setTimeout(() => {
			document.body.contains(box) && document.addEventListener('click', outside);
		}, 100);
		document.body.appendChild(box);
		renderAll();
		// 首次使用或列表未加载时，拉取 cdn.json 并合并新服务器
		uposEnsureServers().then(() => {
			if (!box.isConnected) return;
			renderAll();
		});
	}
	/** 读取设置项里的输入框组件 */
	protected getBSBInput(id: 'bsb.privateId' | 'bsb.publicId' | 'bsb.username') {
		const item = this.settingItem[<'bsb'>id];
		const container = item && (<any>item)._value as HTMLDivElement | undefined;
		return container?.querySelector(`input-${_Slug_}`) as InputArea | null;
	}
	/** 给输入框设置项追加【保存】按钮：输入内容只在点击保存后生效，不会在失焦时自动提交 */
	protected addBSBInputSaveButton(id: 'bsb.privateId' | 'bsb.username', callback: () => void) {
		const item = this.settingItem[<'bsb'>id];
		const container = item && (<any>item)._value as HTMLDivElement | undefined;
		if (!container) return;
		const button = new PushButton();
		button.text = '保存';
		button.style.flex = '0 0 auto';
		button.style.marginLeft = '6px';
		button.addEventListener('change', callback);
		container.appendChild(button);
	}
	/** 点击保存时提交私人 ID 输入框里的内容 */
	protected saveBSBPrivateId() {
		const input = this.getBSBInput('bsb.privateId');
		const value = input?.currentValue;
		if (typeof value === 'string') this.applyBSBPrivateId(value);
	}
	/** 点击保存时提交用户名输入框里的内容 */
	protected saveBSBUsername() {
		const input = this.getBSBInput('bsb.username');
		const value = input?.currentValue;
		if (typeof value === 'string') this.updateBSBUsername(value);
	}
	/**
	 * 应用私人 ID：原样保存用户输入并重新计算只读的公开 ID。  
	 * 私人 ID 经规范化后才是提交给服务器的 userID：< 30 字符时为其小写 MD5（32 位），否则为原值。  
	 * 留空时填充一个新的 32 位随机私人 ID；非空输入不会被替换。
	 */
	protected async applyBSBPrivateId(value: string) {
		const old = user.userStatus!.bsb.privateId || '';
		if (!value) {
			value = bsbGeneratePrivateID();
			this.getBSBInput('bsb.privateId')?.update({ value });
		}
		if (value !== old) user.userStatus!.bsb.privateId = value;
		const seq = ++this.bsbIdSeq;
		const publicId = await bsbGetPublicUserID(bsbNormalizePrivateID(value));
		if (seq !== this.bsbIdSeq) return;
		if (user.userStatus!.bsb.publicId !== publicId) user.userStatus!.bsb.publicId = publicId;
		this.getBSBInput('bsb.publicId')?.update({ value: publicId });
		if (value !== old) this.loadBSBUsername();
	}
	/** 从服务器读取当前用户名并显示到【修改用户名】输入框 */
	protected async loadBSBUsername() {
		const seq = ++this.bsbUsernameSeq;
		if (!bsbGetPrivateUserID()) {
			this.bsbUsername = '';
			return;
		}
		const { data, status } = await bsbGetUsername();
		if (seq !== this.bsbUsernameSeq) return;
		if (status === 200 && data && typeof data.userName === 'string') {
			this.bsbUsername = data.userName;
			this.getBSBInput('bsb.username')?.update({ value: data.userName });
		}
	}
	/** 提交新的用户名（留空则恢复为公开 ID 作为默认显示） */
	protected async updateBSBUsername(value: string) {
		const username = value.trim();
		const input = this.getBSBInput('bsb.username');
		if (username === this.bsbUsername) {
			input?.update({ value: username });
			return;
		}
		if (username.length > 64) {
			toast.error('用户名最多 64 个字符', '未修改');
			input?.update({ value: this.bsbUsername });
			return;
		}
		const { status } = await bsbSetUsername(username);
		if (status === 200) {
			// 直接回显刚提交的用户名，不立即重新读取（服务器 getUsername 走只读副本，可能短暂读到旧值）
			const shownName = username || await bsbGetPublicUserID(bsbGetPrivateUserID());
			this.bsbUsername = shownName;
			input?.update({ value: shownName });
			toast.success(username ? '用户名已修改' : '用户名已恢复为公开 ID');
		} else {
			toast.error('修改用户名失败', status === 429 ? '每分钟只能修改一次用户名' : `HTTP ${status}`);
			input?.update({ value: this.bsbUsername });
		}
	}
	/** 从服务器获取并展示当前用户的贡献数据 */
	protected async showBSBUserInfo() {
		const msg = toast.list('获取用户数据 >>>');
		try {
			const { data, status } = await bsbGetUserInfo();
			if (status !== 200 || !data || typeof data !== 'object') throw new Error(`HTTP ${status}`);
			const num = (v: unknown) => {
				const n = Number(v);
				return Number.isFinite(n) ? n : 0;
			};
			const minutes = num(data.minutesSaved);
			const infoLines = [
				`用户名：${escapeHTMLText(String(data.userName || '（未设置）'))}`,
				`公开 ID：<code style="word-break:break-all;overflow-wrap:anywhere">${escapeHTMLText(String(data.userID || ''))}</code>`,
				`提交片段：${num(data.segmentCount)} 个（被忽略 ${num(data.ignoredSegmentCount)} 个）`,
				`节省时间：${minutes.toFixed(1)} 分钟（约 ${(minutes / 60).toFixed(1)} 小时）`,
				`观看次数：${num(data.viewCount)} 次（被忽略 ${num(data.ignoredViewCount)} 次）`,
				`声望：${num(data.reputation).toFixed(1)}`,
				`警告：${num(data.warnings)} 次`,
				`VIP：${data.vip ? '是' : '否'}`
			];
			alert(`<div style="display:flex;flex-direction:column;gap:2px;min-width:0;max-width:100%;overflow-wrap:anywhere;word-break:break-word;">${infoLines.map(d => `<div>${d}</div>`).join('')}</div>`, '用户数据');
			msg.type = 'success';
			msg.push('已获取用户数据');
		} catch (e) {
			msg.type = 'error';
			msg.push('获取用户数据失败', e);
		} finally {
			msg.delay = user.userStatus!.toast.delay;
		}
	}
	/** 空降助手设置 */
	protected initSettingSponsor() {
		this.menuitem.sponsor.addSetting([
			this.switch(<'bsb'>'bsb.enabled', '空降助手', '跳过视频中的赞助广告', svgSponsorBlock, undefined, '移植自 <a href="https://github.com/hanydd/BilibiliSponsorBlock" target="_blank">BilibiliSponsorBlock</a>（小电视空降助手）。启用后将自动从服务器获取其他用户标注的广告片段并跳过。片段数据由网友共同标注，并非所有视频都有数据，你也可以提交自己标注的片段为空降指挥部添砖加瓦。<br>※ 需要能够访问空降助手服务器，默认使用内置服务器 <code>https://bsb.prts.cc/api/</code>，可在【服务地址】中自定义并自动回退。'),
			this.switch(<'bsb'>'bsb.notice', '跳过提示', '跳过广告时弹出提示', undefined, undefined, '跳过片段后在播放器视频区域的右下角弹出提示，可以点击【撤销】回退到片段开头。'),
			this.switch(<'bsb'>'bsb.cardBadge', '视频卡片', '识别视频卡片中的视频是否有相关标记，并显示标识', undefined, undefined, '识别视频卡片中的视频是否有相关标记，并显示标识。<br>※ 页面中的推荐视频、"看过该视频的还喜欢"等相关视频卡片都会显示。<br>※ 关闭后不再请求服务器，可减少流量消耗。'),
			this.button(<'bsb'>'bsb.servers', '服务地址', () => {
				this.showBSBServers();
			}, '管理空降助手服务器', '管理', svgNet, '按列表顺序依次尝试，请求失败时自动回退到下一个服务器。<br>※ 首次运行或尚未配置时，会从社区维护的服务器列表拉取可用服务器，并按「服务器地址 + /api/」补全后加入列表。<br>※ 手动添加时需要输入完整前缀（含 <code>https://</code> 与 <code>/api/</code>），不会自动补全。<br>※ 修改服务器后会自动按新列表重新获取当前视频的片段数据。'),
			this.inputCustom(<'bsb'>'bsb.privateId', '用户私人 ID', {
				prop: { placeholder: '用户标识' }
			}, () => { },
				'用于记录贡献的私人 ID', undefined, '设置用于 API 请求的私人 ID。<br>※ 留空将随机生成一个新的私人 ID。<br>※ 输入 < 30 字符：自动计算 MD5 得到 32 位后传给服务器。<br>※ 输入 >= 30 字符：直接传原值。<br>※ 参考：<a href="https://github.com/hanydd/BilibiliSponsorBlock/wiki/API#3-%E7%94%A8%E6%88%B7id%E5%85%AC%E5%BC%80id%E5%92%8C%E7%A7%81%E4%BA%BAid" target="_blank">SponsorBlock API 文档</a>'),
			this.inputCustom(<'bsb'>'bsb.publicId', '公开 ID', {
				value: user.userStatus!.bsb.publicId || '',
				prop: { readonly: 'readonly' }
			}, () => { },
				'服务器对外展示的 ID', undefined, '公开 ID 是私人 ID 经过 5000 次循环 SHA-256 计算后的结果。'),
			this.button(<'bsb'>'bsb.userInfo', '用户数据', () => {
				this.showBSBUserInfo();
			}, '查看提交片段数、节省时间等贡献数据', '查看', svgLineChart, '从服务器获取当前私人 ID 对应用户的统计数据：提交片段数、被忽略片段数、观看次数、节省时间、声望、警告与 VIP 状态。'),
			this.inputCustom(<'bsb'>'bsb.username', '修改用户名', {
				prop: { placeholder: '用户名', maxlength: 64, spellcheck: 'false' }
			}, () => { },
				'服务器上显示的用户名', undefined, '设置服务器上展示的用户名（最多 64 个字符）。<br>※ 当前用户名会从服务器读取并填入输入框。<br>※ 修改后点击右侧【保存】才会生效，服务器限制每分钟只能修改一次。<br>※ 清空后点击【保存】可恢复为公开 ID。'),
			this.button(<'bsb'>'bsb.refresh', '刷新片段', () => {
				sponsorBlock.actions.refresh();
			}, '重新从服务器获取片段数据', '刷新', svgNet, '强制忽略服务器缓存重新获取当前视频的片段数据。'),
			this.button(<'bsb'>'bsb.list', '片段列表', async () => {
				await this.showBSBSegments();
			}, '查看并管理当前视频的片段', '查看', svgWarn, '列出当前视频已标注的空降片段，可以点赞/点踩你认为标注质量好或差的片段。点踩后该片段将不再为你显示。'),
		]);
		this.addBSBInputSaveButton('bsb.privateId', () => this.saveBSBPrivateId());
		this.addBSBInputSaveButton('bsb.username', () => this.saveBSBUsername());
		// 初始化私人 ID（留空时生成随机 32 位 ID；非空时保留用户原始输入），并据此刷新公开 ID
		const privateId = user.userStatus!.bsb.privateId || bsbGeneratePrivateID();
		this.getBSBInput('bsb.privateId')?.update({ value: privateId });
		this.applyBSBPrivateId(privateId);
		// 用户名需要请求服务器：打开【空降】设置时再读取，避免每次页面加载都发请求
		this.menuitem.sponsor.addEventListener('click', () => {
			this.loadBSBUsername();
		});
		this.menuitem.sponsor.addCard('分类设定');
		this.menuitem.sponsor.addSetting(BSB_CATEGORIES.map(d => this.selectCustom(<'bsb'>`bsb.category.${d.name}`, d.label, {
			value: sponsorBlock.categoryOptionLabel(<any>d.name),
			candidate: ['禁用', '仅展示', '手动跳过', '自动跳过'],
			styles: {
				'禁用': 'color:#999',
				'仅展示': 'color:#008fd6',
				'手动跳过': 'color:#ff9900',
				'自动跳过': 'color:#00d400;font-weight:bold'
			}
		}, v => {
			sponsorBlock.setCategoryOption(<any>d.name, <SBCategoryOption>['禁用', '仅展示', '手动跳过', '自动跳过'].indexOf(v) - 1);
			// 立即按新设定重新过滤并重排调度
			sponsorBlock.applyCategoryChange();
		}, undefined, undefined, `${d.label}片段的行为设定。【禁用】不获取该分类的片段；【仅展示】只在进度条上标出；【手动跳过】弹出跳过按钮但不自动跳；【自动跳过】到达片段起点时自动跳过。<br>当前颜色：<span style="color:${d.color}">${d.color}</span>`)), 1);
	}
	/** 弹幕设置 */
	protected initSettingDanmaku() {
		this.menuitem.danmaku.addSetting([
			this.switch('dmproto', '协缓弹幕', 'protobuf 弹幕支持', undefined, undefined, '因为B站已放弃维护 xml 弹幕，带来一些问题，比如 90 分钟后无弹幕，所以此项不建议禁用。【重构播放器】默认启用且不受此项影响。'),
			this.switch('dmwrap', '弹幕提权', '允许普权弹幕排版', undefined, undefined, '上古时代存在大量使用换行及空格等特殊字符来提权以达到高级弹幕效果的作品，在 html5 时代无法正常显示，启用此项将恢复普权弹幕排版效果。尽情享受弹幕艺术。【重构播放器】默认启用且不受此项影响。'),
			this.select('dmExtension', '弹幕格式', {
				candidate: ['xml', 'json']
			}, '拓展名', undefined, undefined, '【下载弹幕】及【本地弹幕】使用的弹幕格式，xml 是传统格式，json 是 protobuf 弹幕实际格式，前者一般拥有更小的体积，只是可能丢失彩蛋及部分非法字符。'),
			this.switch('dmContact', '合并弹幕', '本地弹幕或在线弹幕', undefined, undefined, '选择【本地弹幕】或【在线弹幕】是否与播放器内已有弹幕合并。'),
			this.inputCustom(<'dmContact'>'onlineDm', '在线弹幕', {
				prop: { placeholder: 'ss3398' }
			}, v => {
				v && typeof v === 'string' && danmaku.onlineDm(v);
			}, '从其他视频加载弹幕', undefined, '从其他B站视频加载弹幕，可以输入关键 url 或者查询参数，如：<br/>av806828803<br/>av806828803?p=1<br/>aid=806828803&p=1<br/>ss3398<br/>ep84795<br/>注意：【重构播放器】此处加载的弹幕会替换【下载弹幕】的内容！'),
			this.button(<'dmContact'>'localVideo', '本地视频', () => {
				player.changeNaiveVideo();
			}, '播放本地磁盘上的视频', '打开', undefined, '播放本地磁盘上的 mp4 文件。视频及音频编码格式必须是你的设备及浏览器能够支持，推荐视频编码：AVC(H.264)；音频编码：AAC。配合【本地弹幕】或者【在线弹幕】功能等于是一个本地B站播放器~'),
			this.button(<'dmContact'>'localDm', '本地弹幕', () => {
				user.userStatus!.dmExtension === 'json' ? danmaku.localDmJson() : danmaku.localDmXml();
			}, '加载本地磁盘上的弹幕', '打开', undefined, '从本地磁盘上加载弹幕文件，来源可以是下载功能下载的弹幕，拓展名 .xml 或 .json，编码 utf-8。【合并弹幕】项能选择是否与播放器内已有弹幕合并。'),
			this.switch('danmakuProtect', '弹幕保护计划', '<a href="https://github.com/hmjz100/Bilibili-Old/blob/main/danmaku/README.md" target="_blank">查看目录</a>', undefined, undefined, '上古弹幕作品很多高级弹幕都丢失了，幸好本项目备份了一些。启用本功能将自动识别对应作品并使用【在线弹幕】功能加载备份的弹幕，找回曾经的感动。<br>※部分4:3视频请以播放器原始形态观看获取最佳体验，不推荐全屏。')
		])
	}
	/** 样式设置 */
	protected initSettingStyle() {
		this.menuitem.style.addSetting([
			this.switch('header', '恢复旧版顶栏', '替换所有B站页面中的顶栏为旧版', undefined, undefined, '除非替换后实在不和谐，一般都会进行替换。'),
			this.switch('comment', '恢复评论翻页', '替换瀑布流评论区', undefined, undefined, '评论区版本将被固定，可能享受不到B站后续为评论区推出的新功能。本功能有专门独立为一个脚本，不要重复安装。'),
			this.switch('staff', '合作UP主', '联合投稿显示合作 UP 主', undefined, undefined, '在原 av 页 up 主信息处列出所有合作 ，up 主。'),
			this.switch('bangumiEplist', '保留 bangumi 分P', '牺牲特殊背景图', undefined, undefined, '旧版 bangumi 遇到有特殊背景图的视频时，会隐藏播放器下方的分集选择界面，二者不可得兼。'),
			// this.switch('jointime', '注册时间', '个人空间显示账户注册时间'),
			this.switch('history', '纯视频历史', '过滤历史记录页的非视频部分'),
			this.switch('liveRecord', '录屏动态', '允许动态页显示直播录屏'),
			this.switch('commentJumpUrlTitle', '评论超链接标题', '还原为链接或短链接', undefined, undefined, '直接显示链接标题固然方便，但有些时候还是直接显示链接合适。'),
			this.switch('like', '添加点赞功能', '不支持一键三连'),
			this.switch('fullBannerCover', '修正头图分辨率', '顶栏 banner 完整显示不裁剪', undefined, undefined, '旧版顶栏 banner 接口已不再更新，脚本使用新版 banner 接口进行修复，但二者图片分辨率不一致。脚本默认不会去动页面样式以尽可能原汁原味还原旧版页面，导致顶栏 banner 被裁剪显示不全，启用本项将调整顶栏分辨率以完整显示图片。'),
			this.switch('episodeData', '分集数据', 'bangumi', undefined, undefined, '显示bangumi分集播放和弹幕数，原始合计数据移动到鼠标浮动提示中。'),
			this.switch('simpleChinese', '繁 -> 简', '将繁体字幕翻译为简体', undefined, undefined, '识别并替换 CC 字幕繁体并转化为简体，使用内置的简繁对照表机械翻译。'),
			this.switch('commentPicture', '评论图片', '显示评论中的图片')
		]);
	}
	/** 修复设置 */
	protected initSettingRestore() {
		this.menuitem.restore.addSetting([
			this.switch('lostVideo', '失效视频', '尝试获取失效视频信息', undefined, undefined, '修复收藏的失效视频的封面和标题信息，并以红色删除线标记。使用缓存数据恢复的页面重构 av 页默认开启且不受此项影响，其中部分上古失效视频甚至还保留了评论区。'),
			this.switch('disableSleepChcek', '禁用直播间挂机检测', '就喜欢挂后台听个响不行吗！'),
			this.switch('show1080p', '不登录高画质支持', 'dash 模式限定', undefined, v => {
				if (v && !user.userStatus!.accessKey.token) {
					toast.warning('需要启用【账户授权】功能！');
					alert('需要启用【账户授权】功能！是否前往？', '【账户授权】', [{ text: '前往【账户授权】', callback: () => this.show(<'accessKey'>'accessKey.token') }]);
					user.userStatus!.show1080p = false;
				}
			}, 'B站砍掉了不登录能获取的画质，最多只能获取 480P。您可以启用【账户授权】功能，授权本脚本使用您的登录信息，如此您退出登录后依然能获取高画质视频流。本功能只会在请求播放源时添加上登录鉴权，不影响页面其他功能的未登录状态，B站也不会记录您的播放记录。本功能适用于那些经常用浏览器无痕模式上B站的用户。若<strong>非常抱歉</strong>报错请关闭本选项！'),
			this.switch('timeLine', '港澳台新番时间表', '填充首页番剧板块', undefined, undefined, '在首页番剧板块中填充港澳台最新番剧更新信息。只提取了最新的 30 条番剧信息，所以数据中可能不会包含过于久远的更新。本功能只能显示已更新的番剧信息，而不能作为即将更新番剧的预测。'),
			this.switch('searchAllArea', '全区域搜索', '还原港澳台 Bangumi 结果', undefined, undefined, '替换搜索页面默认搜索结果，使能够搜索到港澳台 bangumi。需要特别注意搜索关键词，港澳台译名通常与简中译名不一致，但也不强制要求繁体，如：<br>别当欧尼酱了 -> 不当哥哥了/不當哥哥了<br>本功能只在默认搜索时生效，更改搜索范围无效。另外，启用本功能搜索到的 bangumi 会丢失 ep 列表。'),
			this.switch('watchlater2Av', '稍后再看重定向', '稍后再看重定向回 av 页'),
		]);
	}
	/** 播放设置 */
	protected initSettingPlayer() {
		this.menuitem.player.addSetting([
			this.sliderCustom(<'player'>'playbackRate', '播放速率', {
				min: 0.25,
				max: 5,
				precision: 95,
				value: 1,
				solid: true
			}, e => {
				player.playbackRate(e);
			}, '播放速率调整拓展', undefined, '调节当前 HTML5 播放器速率，拥有比播放器自带的更宽的调整范围。注意：未调整前的当前速率默认为1。'),
			this.switch('webRTC', 'WebRTC', '<strong>关闭</strong>以禁用 p2p 共享带宽', undefined, undefined, 'B站使用【WebRTC】实现 p2p 共享，等同于将您的设备变成了B站的一个视频服务器节点，别人观看相同的视频或直播便可以从您的设备取流而不必访问B站固有的服务器。脚本默认<strong>关闭</strong>了此功能，以减轻小水管的带宽压力，如果您的带宽允许，还是推荐开启，人人为我，我为人人。bilibili~乾杯 - ( ゜-゜)つロ！'),
			this.switch('elecShow', '充电鸣谢', '允许视频结尾的充电鸣谢'),
			this.switch('videoDisableAA', '禁用视频渲染抗锯齿', '详见<a href="https://github.com/MotooriKashin/Bilibili-Old/issues/292" target="_blank">#292</a>说明'),
			this.switch('ugcSection', '视频合集', '以播单形式呈现', undefined, undefined, '视频合集在旧版页面时代本不存在，但其实质类似于上古的播单，所以直接使用播单页面进行模拟。值得一提的是真正的播单页面相关接口已完全被404，如果有幸访问到脚本会直接替换为缓存的播单号769——因为只缓存了这一项数据。另外播单详情页面还是404状态，以后可能也会用缓存数据修复，让后人能一窥范例。'),
			this.switch('heartbeatBlock', '无痕模式', '禁用视频心跳', undefined, undefined, '禁用视频心跳便不会产生播放器历史记录。鉴于B站网页端开始严重限制未登录用户的权限，比如弹幕减少，评论只能看第一页等。可以启用本功能模拟【无痕模式】来使用，享受已登录用户的权限但B站不会知道你看了什么视频。<br/>※ 刷新页面生效')
		]);
		this.menuitem.player.addCard('自动化操作');
		this.menuitem.player.addSetting([
			this.switch(<'automate'>'automate.danmakuFirst', '展开弹幕列表', '而不是推荐视频', undefined, undefined, '载入播放器时右侧面板默认切换到弹幕列表。'),
			this.switch(<'automate'>'automate.showBofqi', '滚动到播放器', '载入视频时', undefined, undefined, '载入播放器时自动滚动到播放器。'),
			this.switch(<'automate'>'automate.screenWide', '宽屏模式', '隐藏播放器右侧面板', undefined, v => v && (user.userStatus!.automate.webFullScreen = false), '载入播放器时自动启用宽屏模式。（与网页全屏二选一）'),
			this.switch(<'automate'>'automate.noDanmaku', '无弹幕模式', '默认关闭弹幕', undefined, undefined, '载入播放器时默认关闭弹幕。'),
			this.switch(<'automate'>'automate.autoPlay', '自动播放', '播放器初始化完成时', undefined, undefined, '播放器加载完成自动播放。'),
			this.switch(<'automate'>'automate.webFullScreen', '网页全屏模式', '载入视频时', undefined, v => v && (user.userStatus!.automate.screenWide = false), '载入播放器时自动网页全屏。（与宽屏模式二选一）'),
			this.switch(<'automate'>'automate.videospeed', '记忆播放速率', '永久继承播放速率设定', undefined, undefined, '默认的记忆播放速率记忆仅同一个网页标签页有效，开启后将代为记忆固定下来。'),
		], 1);
		this.menuitem.player.addCard('限制视频');
		this.menuitem.player.addSetting([
			this.switch(<'videoLimit'>'videoLimit.status', '解除播放限制', '解除区域/APP限制', undefined, undefined, '内置服务器只能获取到 360P，有条件请在下面自定义服务器。'),
			this.select(<'videoLimit'>'videoLimit.server', '代理服务器模式', {
				candidate: ['内置', '自定义']
			}, '<strong>自定义</strong>模式须要填写下面的服务器', undefined, v => {
				if (v === '自定义') {
					if (!user.userStatus!.videoLimit.cn && !user.userStatus!.videoLimit.hk && !user.userStatus!.videoLimit.tw) {
						toast.warning('请至少填选以下代理服务器中的一下再选择！', '服务器请自行搭建或参考【公共反代服务器】');
						user.userStatus!.videoLimit.server = '内置';
						alert('<a href="https://github.com/yujincheng08/BiliRoaming/wiki/%E5%85%AC%E5%85%B1%E8%A7%A3%E6%9E%90%E6%9C%8D%E5%8A%A1%E5%99%A8" target="_blank">https://github.com/yujincheng08/BiliRoaming/</a>', '公共反代服务器');
					} else if (!user.userStatus!.accessKey.token) {
						alert([
							'【公共反代服务器】一般都要求识别您的登录身份才能正常登录',
							'点击【授权】将跳转到账户授权页面，点击【取消】或其他区域返回',
							'<strong>【账户授权】是高风险操作，请仔细阅读相关说明后三思而后操作！</strong>'
						], undefined, [
							{
								text: '授权',
								callback: () => {
									this.show(<'accessKey'>'accessKey.token')
								}
							},
							{
								text: '取消'
							}
						])
					}
				}
			}, '大部分新视频【内置】服务器只能获取到 360P，实在不堪入目，有条件的话还是【自定义】服务器吧。对于大陆用户而言，【自定义】服务器一般填一个台湾就行，或者加上一个泰区。'),
			this.input(<'videoLimit'>'videoLimit.th', '泰区', {
				prop: { type: "url", placeholder: "www.example.com" }
			}, '泰国（东南亚）限定视频反代服务器', undefined, undefined, '解析泰国（东南亚）限定视频所用的代理服务器。东南亚视频暂时无弹幕和评论，有也是其他视频乱入的。'),
			this.input(<'videoLimit'>'videoLimit.tw', '台湾', {
				prop: { type: "url", placeholder: "www.example.com" }
			}, '台湾限定视频反代服务器', undefined, undefined, '解析【仅限台湾地区】视频所用的代理服务器。港澳台限定视频的首选。'),
			this.input(<'videoLimit'>'videoLimit.hk', '港澳', {
				prop: { type: "url", placeholder: "www.example.com" }
			}, '香港澳门限定视频反代服务器', undefined, undefined, '解析【仅限香港澳门地区】视频所用的代理服务器。与台湾不同，香港澳门基本上是绑定在一起的。'),
			this.input(<'videoLimit'>'videoLimit.cn', '大陆', {
				prop: { type: "url", placeholder: "www.example.com" }
			}, '大陆限定视频反代服务器', undefined, undefined, '解析大陆（一般）视频所用的代理服务器。此项一般是留给海外用户用的。'),
		], 2);
		this.menuitem.player.addCard('替换 UPOS 服务器');
		this.menuitem.player.addSetting([
			this.button(<'uposReplace'>'uposReplace.servers', '服务器设置', () => {
				this.showUposServers();
			}, '为泰区、港澳台、一般视频与下载选择 UPOS 服务器，支持测速', '管理', svgNet, '与【空降助手】的服务器设置类似：为不同视频选择 UPOS 服务器，并从 cdn.json 获取、合并新服务器。<br>※ cdn.json 只取【深圳】列表中的 upos-sz- 源，其他地区的源全部舍弃。<br>※ 不再显示地区标签，只按 upos-sz-mirror[xx] 的 xx 硬编码匹配服务商名称；不是该形式或未匹配时不显示标签。<br>※ 内置项目中已收集的 UPOS 服务器始终保留，请求失败不受影响。<br>※ 支持对每个服务器测速（使用当前视频的媒体地址替换主机后请求一段数据），列表会按测速结果实时排序。<br>※ 一般视频、港澳台和下载的选项从上到下依次为：不替换、测速（从当前列表）、智能（从视频地址）、备用（从视频地址）。<br>※ 【测速（从当前列表）】：对每个画质/音频对象取一个标准 /upgcxcode/ 路径，与当前 UPOS 服务器列表里的每个 host 组合测速，把该对象最快 host + 标准路径回填到主地址（备用地址保持原样）。<br>※ 【智能（从视频地址）】：只对当前 playurl 中提取到的优质 host（标准路径 + bilivideo.com + 非 mcdn）测速，按 优质 bilivideo.com（非 mcdn）＞标准（/upgcxcode/ 路径，子项 mcdn＞mountaintoys）＞非标（非 /upgcxcode/ 路径，子项 mcdn＞mountaintoys）的优先级，把最快地址回填到主地址、其余按优先级回填到备用地址；测速失败或候选不足时按静态优先级兜底。<br>※ 【备用（从视频地址）】：使用每个媒体条目自带的 backupurl，把所有带 backupurl 的媒体条目的主备地址都换成 backupurl 里的地址。<br>※ 修改后仅影响之后加载的播放地址。'),
		], 3);
		// 首次使用或列表未加载时拉取 cdn.json 并合并新服务器；失败时保留内置列表
		uposEnsureServers();
	}
	/** 下载设置 */
	protected initSettingDownload() {
		this.menuitem.download.addSetting([
			this.button(<'aria2'>'download', '下载视频', () => {
				download.default();
			}, '当前视频', '视频', undefined, '根据当前设置下载当前网页（顶层）的视频，在页面底部列出所有可用下载源。仅在视频播放页可用。'),
			this.button(<'aria2'>'downloadDm', '下载弹幕', () => {
				danmaku.download();
			}, '当前弹幕', '弹幕', undefined, '下载当前视频的弹幕，你可以在【弹幕格式】里选择要保存的格式，详见对应设置项说明。文件名格式为“视频标题(分P标题).扩展名”或者“aid.cid.扩展名”。'),
			this.button(<'aria2'>'downloadImg', '下载图片', () => {
				download.image();
			}, '当前封面', '图片', undefined, '下载当前封面，如果有其他特殊图片，如专栏正文图片，也会一并显示。请右键对应的<strong>图片另存为</strong>。'),
			this.switch('downloadButton', '下载按钮', '播放器右侧', undefined, undefined, '在旧版播放器右侧添加下载按钮，呼出并滚动到下载设置界面，以方便快捷下载。'),
			this.chockboxs('downloadType', '请求的文件类型', ['mp4', 'dash', 'flv'], '视频封装格式', undefined, () => download.destory(), '勾选视频的封装类型，具体能不能获取到两说。封装类型≠编码类型：①mp4 封装，视频编码 avc+音频编码 aac，画质上限 1080P。②flv 封装，编码同 mp4，但可能切分成多个分段，须手动合并。③dash，未封装的视频轨和音频轨，以编码格式分类，aac 为音频轨（含 flac、杜比全景声），avc、hev 和 av1 为视频轨（任选其一即可），须下载音视频轨各一条后手动封装为一个视频文件。另外【解除区域限制】功能获取到的下载源不受本项限制。<br>※ 2022年11月2日以后的视频已经没有 flv 封装。'),
			this.switch('TVresource', '请求tv端视频源', '无水印', undefined, e => {
				e && alert('下载TV源必须将【referer】置空，否则会 403（无权访问）！另外浏览器不支持配置 UA 和 referer，请更换【下载方式】！', '403 警告', [
					{
						text: '置空 referer',
						callback: () => user.userStatus!.referer = ''
					}
				])
				download.destory()
			}, '请求 TV 端下载源，唯一的优势是可能无 Bilibili 水印。注意：①B站 tv 端大会员不通用，所以可能无法获取到大会员视频或画质。②需要进行【账户授权】，否则只能以游客身份获取下载数据。③TV 源要求特定的 UA 且不能发送 referer，基本无法通过浏览器直接下载（403 无权访问），请选择其他下载工具。④mp4 封装的并非 tv 源。'),
			this.select('downloadQn', '画质', {
				candidate: ["0", "15", "16", "32", "48", "64", "74", "80", "100", "112", "116", "120", "125", "126", "127"]
			}, 'flv限定', undefined, () => download.destory(), '画质参数，只针对 flv 封装。mp4 封装没得选，dash 则由于特性会一次性提供所有画质选项。'),
			this.select('downloadMethod', '下载方式', {
				candidate: ['浏览器', 'IDM', 'ef2', 'aria2', 'aria2rpc', 'curl']
			}, '浏览器或第三方工具', undefined, e => {
				switch (e) {
					case '浏览器':
						alert('由于浏览器安全限制，直接鼠标左键点击很难触发下载功能，更良好的习惯是右键要下载的文件选择【另存为】（不同浏览器可能命名不同）', '浏览器下载')
						break;
					case 'IDM':
						alert('<a href="https://www.internetdownloadmanager.com/" target="_blank">IDM（Internet Download Manager）</a>是 Windows 端著名的的下载工具，本方式将下载数据生成 IDM 导出文件，您可以在打开 IDM -> 任务 -> 导入 -> 从"IDM导出文件"导入开始下载。虽然有点麻烦，但是 IDM 支持配置 UA 和 referer，并且下载速度的确不是浏览器能比的。', 'IDM 导出文件');
						break;
					case 'ef2':
						alert('<a href="https://github.com/MotooriKashin/ef2" target="_blank">ef2</a>是原脚本作者 MotooriKashin 开发的一款开源的 IDM 辅助工具，支持直接从浏览器里拉起 IDM 进行下载，免去使用 IDM 导出文件的繁琐，同时解放你的鼠标左键。', 'ef2 辅助下载');
						break;
					case 'aria2':
						alert('<a href="https://github.com/aria2/aria2" target="_blank">aria2</a> 是著名的开源命令行下载工具，本方式将下载命令复制到剪切板。命令行不是一般人能使用的工具，没有相应知识储备和使用习惯不推荐选择。', 'aria2');
						break;
					case 'aria2rpc':
						alert('aria2 支持 rpc 方式进行下载，正确配置后方便程度不亚于 ef2 方式，唯一的问题是配置起来有亿点麻烦。</br>是否跳转到 rpc 相关设置？', 'aria2 rpc', [
							{
								text: 'RPC 配置',
								callback: () => this.show(<'aria2'>'aria2.server')
							},
							{
								text: '不必了'
							}
						]);
						break;
					case 'curl':
						alert('<a href="https://curl.se/" target="_blank">curl</a> 是著名的开源命令行下载工具，本方式将下载命令复制到剪切板。命令行不是一般人能使用的工具，没有相应知识储备和使用习惯不推荐选择。', 'curl');
						break;
					default:
						break;
				}
			}, '使用浏览器下载请右键另存为而不是左键点击！其他选项需要使用对应工具，详见对应选项弹窗说明。'),
			this.input('userAgent', 'User-Agent', {
				candidate: [
					'Bilibili Freedoooooom/MarkII',
					'Mozilla/5.0 BiliDroid/7.0.0 (bbcallen@gmail.com)',
					navigator.userAgent
				]
			}, '鉴权参数', undefined, undefined, '下载工具发送给服务器的身份标志，鉴权关键参数之一，无效的 User-Agent 将导致 403 无权访问。<strong>除非你知道自己在修改什么，否则请不要轻易调整此项。</strong>此项只在使用第三方下载方式时有效。'),
			this.input('referer', 'referer', {
				candidate: [location.origin]
			}, '鉴权参数', undefined, v => {
				v && alert('您勾选了下载 TV 源，根据经验必须将 referer 置空，不然会触发 403（无权访问）！是否撤销输入将 referer 置空？还是取消勾选 tv 源？', '设置冲突', [
					{
						text: '置空 referer',
						callback: () => user.userStatus!.referer = ''
					},
					{
						text: '取消勾选 tv 源',
						callback: () => user.userStatus!.TVresource = false
					}
				])
			}, '下载时发送给服务器的标志之一，鉴权关键参数之一，无效的 User-Agent 将导致 403 无权访问。此项在网页端必须存在，而且一般为主站域名，但是 <strong>TV、APP 等源此项必须为空！</strong>'),
			this.input('filepath', '下载目录', {}, '保存下载文件的本地磁盘目录', undefined, undefined, 'ef2、aria2、aria2rpc 和 curl 方式限定。Windows 平台请注意使用反斜杠哦。')
		]);
		this.menuitem.download.addCard('aria2 相关');
		this.menuitem.download.addSetting([
			this.input(<'aria2'>'aria2.server', 'RPC 服务器', {
				prop: { type: "url", placeholder: "http://localhost" },
				candidate: ['http://localhost']
			}, '本地或远程链接', undefined, undefined, '端口号请另外输入。建议使用下方按钮测试 RPC 连接可用性。'),
			this.input(<'aria2'>'aria2.port', '端口', {
				prop: { type: "number", placeholder: "6800" },
				candidate: ['6800']
			}, '本地或远程端口', undefined, undefined, '服务器链接另外输入。建议使用下方按钮测试 RPC 连接可用性。'),
			this.input(<'aria2'>'aria2.token', 'token', {
				prop: { type: "password" }
			}, '鉴权', undefined, undefined, '如果 RPC 服务器启用了 token 鉴权的话。'),
			this.slider(<'aria2'>'aria2.split', '分段数目', {
				min: 1,
				max: 16,
				precision: 15
			}, '分段并发下载', undefined, undefined, '对于支持断点续传的文件，启用多线程同时并发下载通常是一种非常有效的提高下载速度的方法。如果需要请自行调整一个合适的并发数，1 表示不并发下载。值得注意的是，部分服务器会限制并发连接数目，并发连接过多有触发风控甚至被临时封禁的风险，所以并不是并发数越多越好。'),
			this.slider(<'aria2'>'aria2.size', '分段大小', {
				min: 1,
				max: 20,
				precision: 19
			}, '单位：/MB', undefined, undefined, '如果一个文件有多个下载源，那么此项会间接决定使用几个下载源。一旦要下载的文件不小于此项的2倍，aria2便会同时尝试连接多个下载源。这也是提高下载速率的有效方法。注意：某种意义上此项是越小越好，原因不言而喻。'),
			this.button(<'aria2'>'aria2.test', '测试 RPC 连接', () => {
				const msg = toast.list('正在测试 RPC 连接 >>>');
				// 无参构造 = 使用当前用户设置（服务器/端口/token），与下载流程保持一致
				new Aria2().getVersion()
					.then(d => {
						msg.type = 'success';
						msg.push(`> -------aria2 v${d.version}-------`, ...d.enabledFeatures);
					})
					.catch(e => {
						msg.type = 'error';
						msg.push('> RPC 链接失败 ಥ_ಥ', e);
					})
					.finally(() => {
						msg.delay = 4;
					});
			}, '获取 aria2 信息', 'ping', undefined, '请确定正确配置并启用了 aria2 的 RPC 服务器。')
		], 1);
		this.menuitem.download.addCard('ef2 相关');
		this.menuitem.download.addSetting([
			this.switch(<'ef2'>'ef2.delay', '稍后下载', '添加到 IDM 下载队列但不开始', undefined, undefined, '要开始时请手动到 IDM 队列里点击开始。本项可以用来批量下载而不弹出多个窗口。注意：B站视频源使用的是临时链接，过期后无法访问，请及时下载或清理。'),
			this.switch(<'ef2'>'ef2.silence', '静默下载', '跳过 IDM 确认对话框', undefined, undefined, '默认情况下 IDM 会弹窗询问是否确认下载，在该确认框中可以调整保存目录和文件名等操作。启用本项以跳过该确认框。')
		], 2);
	}
	/**
	 * 新建开关设置
	 * @param id 用户数据键或链式字符串，链式字符串用来提取深层数据
	 * @param label 标题
	 * @param sub 副标题
	 * @param svg 图标
	 * @param callback 用户调整设置的回调，将新值作为第一个参数传入
	 * @param desc 浮动窗口
	 */
	protected switch(id: keyof typeof userStatus, label: string, sub?: string, svg?: string, callback?: (value: boolean) => void, desc?: string) {
		const item = new SettingItem();
		const button = new SwitchButton();
		const arr = id.split('.');
		let looping = false;
		item.init(arr.join(''), label, sub, svg);
		button.update(Chain.getStatus(id));
		button.addEventListener('change', () => {
			looping = true;
			Chain.setStatus(id, button.value);
			callback && callback(button.value);
		});
		user.bindChange(<'toast'>arr.shift(), v => {
			looping || button.update(Chain.getStatus(arr.join('.'), v));
			looping = false;
		});
		item.value(button);
		this.settingItem[id] = item;
		desc && new Desc().value(label, desc, item);
		return item;
	}
	/**
	 * 新建下拉菜单设置
	 * @param id 用户数据键或链式字符串，链式字符串用来提取深层数据
	 * @param label 标题
	 * @param value 配置数据
	 * @param sub 副标题
	 * @param svg 图标
	 * @param callback 用户调整设置的回调，将新值作为第一个参数传入
	 * @param desc 浮动窗口
	 */
	protected select(id: keyof typeof userStatus, label: string, value: ISelectMenuValue, sub?: string, svg?: string, callback?: (value: string) => void, desc?: string) {
		const item = new SettingItem();
		const select = new SelectMenu();
		const arr = id.split('.');
		let looping = false;
		item.init(arr.join(''), label, sub, svg);
		value.value = Chain.getStatus(id);
		select.update(value);
		select.addEventListener('change', () => {
			looping = true;
			Chain.setStatus(id, select.value);
			callback && callback(select.value);
		});
		user.bindChange(<'toast'>arr.shift(), v => {
			looping || (select.value = Chain.getStatus(arr.join('.'), v));
			looping = false;
		});
		item.value(select);
		this.settingItem[id] = item;
		desc && new Desc().value(label, desc, item);
		return item;
	}
	/**
	 * 创建滑动条菜单设置
	 * @param id 用户数据键或链式字符串，链式字符串用来提取深层数据
	 * @param label 标题
	 * @param value 配置数据
	 * @param sub 副标题
	 * @param svg 图标
	 * @param callback 用户调整设置的回调，将新值作为第一个参数传入
	 * @param desc 浮动窗口
	 */
	protected slider(id: keyof typeof userStatus, label: string, value: ISliderBlockValue, sub?: string, svg?: string, callback?: (value: number) => void, desc?: string) {
		const item = new SettingItem();
		const slider = new SliderBlock();
		const arr = id.split('.');
		let looping = false;
		item.init(arr.join(''), label, sub, svg);
		value.value = Chain.getStatus(id);
		slider.update(value);
		slider.addEventListener('change', () => {
			looping = true
			Chain.setStatus(id, slider.value);
			callback && callback(slider.value);
		});
		user.bindChange(<'toast'>arr.shift(), v => {
			looping || (slider.value = Chain.getStatus(arr.join('.'), v));
			looping = false;
		});
		item.value(slider);
		this.settingItem[id] = item;
		desc && new Desc().value(label, desc, item);
		return item;
	}
	/**
	 * 创建自定义滑动条菜单设置
	 * @param id 用来索引的字符串
	 * @param label 标题
	 * @param value 配置数据
	 * @param callback 输入回调
	 * @param sub 副标题
	 * @param svg 图标
	 * @param desc 浮动窗口
	 */
	protected sliderCustom(id: keyof typeof userStatus, label: string, value: ISliderBlockValue, callback: (value: number) => void, sub?: string, svg?: string, desc?: string) {
		const item = new SettingItem();
		const slider = new SliderBlock();
		item.init('', label, sub, svg);
		slider.update(value);
		slider.addEventListener('change', () => {
			callback(slider.value);
		});
		item.value(slider);
		this.settingItem[id] = item;
		desc && new Desc().value(label, desc, item);
		return item;
	}
	/**
	 * 创建自定义下拉菜单设置，值由回调自行维护，不写入用户数据
	 * @param id 用来索引的字符串
	 * @param label 标题
	 * @param value 配置数据
	 * @param callback 用户调整设置的回调，新值将作为第一个参数传入
	 * @param sub 副标题
	 * @param svg 图标
	 * @param desc 浮动窗口
	 */
	protected selectCustom(id: keyof typeof userStatus, label: string, value: ISelectMenuValue, callback: (value: string) => void, sub?: string, svg?: string, desc?: string) {
		const item = new SettingItem();
		const select = new SelectMenu();
		item.init('', label, sub, svg);
		select.update(value);
		select.addEventListener('change', () => {
			callback(select.value);
		});
		item.value(select);
		this.settingItem[id] = item;
		desc && new Desc().value(label, desc, item);
		return item;
	}
	/**
	 * 创建自定义输入框设置
	 * @param id 用来索引的字符串
	 * @param label 标题
	 * @param value 配置数据
	 * @param callback 输入回调
	 * @param sub 副标题
	 * @param svg 图标
	 * @param desc 浮动窗口
	 */
	protected inputCustom(id: keyof typeof userStatus, label: string, value: IInputAreaValue, callback: (input: string | FileList) => void, sub?: string, svg?: string, desc?: string) {
		const item = new SettingItem();
		const input = new InputArea();
		item.init('', label, sub, svg);
		input.update(value);
		input.addEventListener('change', () => {
			callback(input.value);
		});
		item.value(input);
		this.settingItem[id] = item;
		desc && new Desc().value(label, desc, item);
		return item;
	}
	/**
	 * 创建输入框设置
	 * @param id 用户数据键或链式字符串，链式字符串用来提取深层数据
	 * @param label 标题
	 * @param value 配置数据
	 * @param sub 副标题
	 * @param svg 图标
	 * @param callback 输入回调
	 * @param desc 浮动窗口
	 */
	protected input(id: keyof typeof userStatus, label: string, value: IInputAreaValue, sub?: string, svg?: string, callback?: (input: string | FileList) => void, desc?: string) {
		const item = new SettingItem();
		const input = new InputArea();
		const arr = id.split('.');
		let looping = false;
		item.init(arr.join(''), label, sub, svg);
		value.value = Chain.getStatus(id);
		input.update(value);
		input.addEventListener('change', () => {
			looping = true
			Chain.setStatus(id, input.value);
			callback && callback(input.value);
		});
		user.bindChange(<'toast'>arr.shift(), v => {
			looping || (input.value = Chain.getStatus(arr.join('.'), v));
			looping = false;
		});
		item.value(input);
		this.settingItem[id] = item;
		desc && new Desc().value(label, desc, item);
		return item;
	}
	/**
	 * 创建按钮设置
	 * @param id 用来索引的字符串
	 * @param label 标题
	 * @param callback 按钮点击回调
	 * @param sub 副标题
	 * @param text 按钮文字
	 * @param svg 图标
	 * @param desc 浮动窗口
	 */
	protected button(id: keyof typeof userStatus, label: string, callback: () => void, sub?: string, text?: string, svg?: string, desc?: string) {
		const item = new SettingItem();
		const button = new PushButton();
		item.init('', label, sub, svg);
		text && (button.text = text);
		button.addEventListener('change', ev => {
			callback();
		});
		item.value(button);
		this.settingItem[id] = item;
		desc && new Desc().value(label, desc, item);
		return item;
	}
	/**
	 * 新建复选框设置
	 * @param id 用户数据键或链式字符串，链式字符串用来提取深层数据
	 * @param label 标题
	 * @param values 配置数据
	 * @param sub 副标题
	 * @param svg 图标
	 * @param callback 用户调整设置的回调，将新值作为第一个参数传入
	 * @param desc 浮动窗口
	 */
	protected chockboxs(id: keyof typeof userStatus, label: string, values: string[], sub?: string, svg?: string, callback?: (value: string[]) => void, desc?: string) {
		const item = new SettingItem();
		const checkboxs = new CheckBoxs();
		const arr = id.split('.');
		let looping = false;
		item.init(arr.join(''), label, sub, svg);
		checkboxs.update(values);
		checkboxs.value = Array.from(Chain.getStatus(id));
		checkboxs.addEventListener('change', () => {
			looping = true;
			Chain.setStatus(id, checkboxs.value);
			callback && callback(checkboxs.value);
		})
		user.bindChange(<'toast'>arr.shift(), v => {
			looping || (checkboxs.value = Chain.getStatus(arr.join('.'), v));
			looping = false;
		});
		item.value(checkboxs);
		this.settingItem[id] = item;
		desc && new Desc().value(label, desc, item);
		return item;
	}
	/**
	 * 显示设置面板
	 * @param id 设置项注册id，id不在可选项时可以使用强制断言
	 * @example
	 * this.show('accessKey.token') // 显示设置面板并滚动到【账户授权】那一项
	 * this.show(<'accessKey'>'accessKey.token') // TypeScript 强制断言
	 */
	show(id?: keyof typeof userStatus) {
		this.interface.show();
		if (id && this.settingItem[id]) {
			this.settingItem[id].dispatchEvent(new Event('show'));
		} else {
			this.menuitem.common.click();
		}
	}
}