import { CustomElementsInterface } from "../../../utils/customelement";
import html from '../../../html/popupbox.html';
import svgFork from "../../../svg/fork.svg";

/** 对节点添加点击事件监听，点击节点意外的地方自动移除改节点。注意：需要主动调用`enable`方法开始监听 */
export class ClickOutRemove {
    /** 已启用监听 */
    private enabled = false;
    /** 延时挂载 document 监听的定时器 */
    private timer?: number;
    constructor(private target: HTMLElement) { }
    /** 移除节点 */
    private remove = () => {
        this.target.remove();
        this.disable();
    }
    /**
     * 点击弹窗外部时移除节点。  
     * 与【片段列表】窗口一致：用包含关系判断点击是否发生在弹窗内，而不拦截/阻止事件传播。
     * 这样双击、拖动选中文本等操作不会误触发“点击外部”的逻辑。
     */
    private outside = (e: MouseEvent) => {
        if (this.target.contains(<Node>e.target) || e.composedPath().includes(this.target)) return;
        this.remove();
    }
    /** 停止监听 */
    disable = () => {
        this.enabled = false;
        this.timer !== undefined && clearTimeout(this.timer);
        this.timer = undefined;
        document.removeEventListener("click", this.outside);
        return this;
    }
    /** 开始监听 */
    enable = () => {
        if (this.enabled) return this;
        this.enabled = true;
        this.timer = setTimeout(() => {
            this.timer = undefined;
            // 延时期间可能已经被禁用/重新设置
            this.enabled && document.addEventListener("click", this.outside);
        }, 100);
        return this;
    }
}
export class PopupBox extends HTMLElement implements CustomElementsInterface {
    private _contain: HTMLDivElement;
    private _fork: HTMLDivElement;
    private clickOutRemove: ClickOutRemove;
    private $fork = true;
    constructor() {
        super();
        const root = this.attachShadow({ mode: "closed" });
        root.innerHTML = html;
        this._contain = <HTMLDivElement>root.children[0].children[0];
        this._fork = <HTMLDivElement>root.children[0].children[1];
        this._fork.innerHTML = svgFork;
        this._fork.addEventListener("click", () => this.remove());
        this.clickOutRemove = new ClickOutRemove(this);
    }
    insertAdjacentElement(where: InsertPosition, element: Element) {
        this._contain.insertAdjacentElement(where, element);
        return element;
    }
    insertAdjacentHTML(position: InsertPosition, text: string) {
        return this._contain.insertAdjacentHTML(position, text);
    }
    insertAdjacentText(where: InsertPosition, data: string) {
        return this._contain.insertAdjacentText(where, data);
    }
    append(...nodes: (string | Node)[]): void {
        this._contain.append(...nodes);
    }
    appendChild<T extends Node>(node: T): T {
        this._contain.appendChild(node);
        return node;
    }
    replaceChildren(...nodes: (string | Node)[]): void {
        this._contain.replaceChildren(...nodes)
    }
    setAttribute(qualifiedName: string, value: string): void {
        this._contain.setAttribute(qualifiedName, value);
    }
    getAttribute(qualifiedName: string): string | null {
        return this._contain.getAttribute(qualifiedName);
    }
    get style() {
        return this._contain.style;
    }
    get innerHTML() {
        return this._contain.innerHTML;
    }
    set innerHTML(v) {
        this._contain.innerHTML = v;
    }
    /** 设置是否显示关闭按钮，不显示则点击节点外部自动关闭 */
    get fork() {
        return this.$fork;
    }
    set fork(v) {
        this.$fork = v;
        this._fork.style.display = v ? '' : 'none';
        if (v) {
            this.clickOutRemove.disable();
        } else {
            this.clickOutRemove.enable();
        }
    }
}
customElements.get(`popupbox-${_Slug_}`) || customElements.define(`popupbox-${_Slug_}`, PopupBox);