// Lettore a pagine virtuali: disegna solo le pagine vicine a quella visibile.
import { h, clear } from './ui.js';

const MAX_RENDERED = 7;      // pagine disegnate contemporaneamente (limite memoria su iPad)
const GAP = 12;

export class Viewer {
  constructor(container, pdf, { from = 1, to = pdf.numPages, startPage = from, onPageChange } = {}) {
    this.container = container;
    this.pdf = pdf;
    this.from = Math.max(1, from);
    this.to = Math.min(pdf.numPages, to);
    this.onPageChange = onPageChange;
    this.zoom = 1;               // moltiplicatore rispetto alla larghezza dello schermo
    this.rendered = new Map();   // pagina -> { canvas, task }
    this.sizes = new Map();      // pagina -> { w, h } in punti PDF
    this.current = startPage;
    this.destroyed = false;
    this.renderQueue = Promise.resolve();
    this.init(startPage);
  }

  async init(startPage) {
    const first = await this.pdf.getPage(this.from);
    const vp = first.getViewport({ scale: 1 });
    this.defaultSize = { w: vp.width, h: vp.height };
    this.sizes.set(this.from, this.defaultSize);
    clear(this.container);
    this.scroller = h('div', { class: 'viewer-scroll', tabindex: '0' });
    this.pagesEl = h('div', { class: 'viewer-pages' });
    this.scroller.appendChild(this.pagesEl);
    this.container.appendChild(this.scroller);
    this.slots = new Map();
    for (let n = this.from; n <= this.to; n++) {
      const slot = h('div', { class: 'page-slot', 'data-page': n },
        h('div', { class: 'page-num' }, `p. ${n}`));
      this.slots.set(n, slot);
      this.pagesEl.appendChild(slot);
    }
    this.layout();
    this.observer = new IntersectionObserver((entries) => this.onIntersect(entries), {
      root: this.scroller, rootMargin: '150% 0px',
    });
    this.slots.forEach((s) => this.observer.observe(s));
    this.visible = new Set();
    this.scroller.addEventListener('scroll', () => this.onScroll(), { passive: true });
    this.resizeObs = new ResizeObserver(() => {
      const w = this.scroller.clientWidth;
      if (w && w !== this.lastWidth) { this.lastWidth = w; this.relayout(); }
    });
    this.resizeObs.observe(this.scroller);
    this.lastWidth = this.scroller.clientWidth;
    this.goTo(startPage, false);
  }

  pageWidthPx() {
    const avail = Math.max(200, this.scroller.clientWidth - 24);
    return Math.min(avail, 1100) * this.zoom;
  }

  slotSize(n) {
    const s = this.sizes.get(n) || this.defaultSize;
    const w = this.pageWidthPx();
    return { w, h: Math.round((w * s.h) / s.w) };
  }

  layout() {
    for (const [n, slot] of this.slots) {
      const { w, h: ht } = this.slotSize(n);
      slot.style.width = `${Math.round(w)}px`;
      slot.style.height = `${ht}px`;
      slot.style.marginBottom = `${GAP}px`;
    }
  }

  relayout() {
    const keep = this.current;
    this.layout();
    for (const n of [...this.rendered.keys()]) this.unrender(n);
    this.goTo(keep, false);
    this.renderVisible();
  }

  setZoom(z) {
    this.zoom = Math.min(3, Math.max(0.5, z));
    this.relayout();
  }

  goTo(n, smooth = true) {
    n = Math.min(this.to, Math.max(this.from, Number(n) || this.from));
    const slot = this.slots && this.slots.get(n);
    if (!slot) { this.current = n; return; }
    const near = Math.abs(n - this.current) <= 2;
    this.scroller.scrollTo({ top: slot.offsetTop - 8, behavior: smooth && near ? 'smooth' : 'auto' });
    this.setCurrent(n);
  }

  setCurrent(n) {
    if (n === this.current && this.announced) return;
    this.current = n;
    this.announced = true;
    this.onPageChange && this.onPageChange(n);
  }

  onScroll() {
    if (this.scrollRaf) return;
    this.scrollRaf = requestAnimationFrame(() => {
      this.scrollRaf = null;
      const mid = this.scroller.scrollTop + this.scroller.clientHeight / 3;
      // ricerca binaria sulla posizione delle pagine
      let lo = this.from, hi = this.to;
      while (lo < hi) {
        const m = Math.floor((lo + hi + 1) / 2);
        if (this.slots.get(m).offsetTop <= mid) lo = m; else hi = m - 1;
      }
      this.setCurrent(lo);
    });
  }

  onIntersect(entries) {
    for (const e of entries) {
      const n = Number(e.target.dataset.page);
      if (e.isIntersecting) this.visible.add(n); else this.visible.delete(n);
    }
    this.renderVisible();
  }

  renderVisible() {
    if (this.destroyed) return;
    const wanted = [...this.visible].sort((a, b) => Math.abs(a - this.current) - Math.abs(b - this.current)).slice(0, MAX_RENDERED);
    for (const n of [...this.rendered.keys()]) if (!wanted.includes(n)) this.unrender(n);
    for (const n of wanted) if (!this.rendered.has(n)) this.render(n);
  }

  render(n) {
    const entry = { canvas: null, task: null, cancelled: false };
    this.rendered.set(n, entry);
    this.renderQueue = this.renderQueue.then(async () => {
      if (entry.cancelled || this.destroyed) return;
      try {
        const page = await this.pdf.getPage(n);
        if (entry.cancelled || this.destroyed) { page.cleanup(); return; }
        const base = page.getViewport({ scale: 1 });
        const prev = this.sizes.get(n);
        if (!prev || prev.w !== base.width || prev.h !== base.height) {
          this.sizes.set(n, { w: base.width, h: base.height });
          const { w, h: ht } = this.slotSize(n);
          const slot = this.slots.get(n);
          slot.style.width = `${Math.round(w)}px`;
          slot.style.height = `${ht}px`;
        }
        const cssW = this.slotSize(n).w;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const scale = (cssW / base.width) * dpr;
        const vp = page.getViewport({ scale });
        const canvas = document.createElement('canvas');
        canvas.width = Math.floor(vp.width);
        canvas.height = Math.floor(vp.height);
        canvas.className = 'page-canvas';
        entry.canvas = canvas;
        entry.task = page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport: vp });
        await entry.task.promise;
        if (entry.cancelled || this.destroyed) { this.freeCanvas(canvas); page.cleanup(); return; }
        const slot = this.slots.get(n);
        const old = slot.querySelector('canvas');
        if (old) { this.freeCanvas(old); old.remove(); }
        slot.appendChild(canvas);
        slot.classList.add('ready');
        page.cleanup();
      } catch (err) {
        if (err && err.name === 'RenderingCancelledException') return;
        console.warn('Pagina non disegnata', n, err);
        const slot = this.slots.get(n);
        if (slot) slot.classList.add('error');
      }
    });
  }

  freeCanvas(c) {
    // su Safari la memoria dei canvas si libera solo azzerandone le dimensioni
    c.width = 0; c.height = 0;
  }

  unrender(n) {
    const entry = this.rendered.get(n);
    if (!entry) return;
    entry.cancelled = true;
    if (entry.task) { try { entry.task.cancel(); } catch { /* già finito */ } }
    const slot = this.slots.get(n);
    if (slot) {
      const c = slot.querySelector('canvas');
      if (c) { this.freeCanvas(c); c.remove(); }
      slot.classList.remove('ready');
    }
    if (entry.canvas) this.freeCanvas(entry.canvas);
    this.rendered.delete(n);
  }

  destroy() {
    this.destroyed = true;
    if (this.observer) this.observer.disconnect();
    if (this.resizeObs) this.resizeObs.disconnect();
    for (const n of [...this.rendered.keys()]) this.unrender(n);
  }
}
