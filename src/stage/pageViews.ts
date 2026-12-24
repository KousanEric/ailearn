// Several pictures on one page, all drawn by one renderer into one canvas that lies behind the text.
import { type Camera, type Scene, WebGLRenderer } from 'three';
import { setLook } from './gym.ts';

export class PageViews {
  readonly renderer: WebGLRenderer;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
    // Kept cheap on purpose: these pages usually run next to the training they show.
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.25));
    setLook(this.renderer);
  }

  /** Empties the whole page. */
  begin(): void {
    const { renderer } = this;
    const canvas = renderer.domElement;
    if (canvas.width !== Math.floor(innerWidth * renderer.getPixelRatio()) || canvas.height !== Math.floor(innerHeight * renderer.getPixelRatio())) renderer.setSize(innerWidth, innerHeight, false);
    renderer.setScissorTest(false);
    // Drawing the gym leaves its own opaque colour behind. The page between the pictures must stay see-through.
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
  }
  /** Where this part of the page is, or null if nobody can see it now. */
  where(el: HTMLElement): DOMRect | null {
    const b = el.getBoundingClientRect();
    return b.bottom < 0 || b.top > innerHeight || b.width === 0 ? null : b;
  }
  draw(b: DOMRect, scene: Scene, camera: Camera): void {
    const { renderer } = this;
    const bottom = innerHeight - b.bottom;
    renderer.setScissorTest(true);
    renderer.setViewport(b.left, bottom, b.width, b.height);
    renderer.setScissor(b.left, bottom, b.width, b.height);
    renderer.render(scene, camera);
    renderer.setScissorTest(false); // the gym draws its shadows elsewhere before the next picture
  }
}
