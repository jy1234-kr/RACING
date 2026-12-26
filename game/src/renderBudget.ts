// Keep HUD at CSS resolution. Adjust only the 3D buffer after sustained misses.
// At 60 Hz a missed refresh costs ~33 ms. Higher-refresh displays can also
// alternate short and long frames, so use the whole window as well.
export class RenderBudget {
  private samples = 0;
  private time = 0;
  private misses = 0;
  private stable = 0;
  private scale = 1;
  private ceiling = 1;
  private pixelCap = 1280 * 720;
  private maxDpr = 1.25;
  private minScale = 0.5;
  configure(pixelCap: number, maxDpr: number, minScale: number) {
    this.pixelCap = pixelCap;
    this.maxDpr = maxDpr;
    this.minScale = minScale;
    this.scale = 1;
    this.samples = this.misses = this.time = this.stable = 0;
  }
  resize(w:number, h:number, dpr:number, touch=false) {
    // Keep phone sharpness, cap desktop/Chromebook fillrate to the active budget.
    const pixels = touch ? Math.min(this.pixelCap, 1920 * 1080) : this.pixelCap;
    this.ceiling = Math.min(dpr, this.maxDpr, Math.sqrt(pixels / (w * h)));
    this.samples = this.misses = this.time = this.stable = 0;
    return this.ceiling * this.scale;
  }
  sample(dt:number) {
    if (dt <= 0 || dt >= .1) return;
    this.time += dt;
    this.samples++;
    if (dt > .021) this.misses++;
    const meanSoFar = this.time / this.samples;
    const window = meanSoFar > .025 ? .75 : 1.5;
    if (this.time < window) return;
    const mean = this.time / this.samples;
    const slow = mean > .0185 || (mean > .0172 && this.misses > .05 * this.samples);
    this.stable = !slow && mean < .017 && this.misses <= 1 ? this.stable + 1 : 0;
    this.time = this.samples = this.misses = 0;
    const drop = mean > .03 ? .18 : .12;
    const next = slow ? Math.max(this.minScale, this.scale - drop) :
      this.stable >= 6 ? Math.min(1, this.scale + .06) : this.scale;
    if (next === this.scale) return;
    this.stable = 0;
    this.scale = next;
    return next * this.ceiling;
  }
}
