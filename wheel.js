// High-DPI Canvas Spin Wheel renderer, exact landing math, and gentle Web Audio tick/chime

import { secureRandom } from "./store.js";

export const TWO_PI = Math.PI * 2;
// Pointer sits at exact 3 o'clock on the canvas coordinate system (0 radians)
export const POINTER_ANGLE = 0;

// Classic 4-color wheel palette matching the Loom video reference
export const SLICE_PALETTE = [
  { bg: "#d92136", fg: "#ffffff" }, // Red
  { bg: "#f7d046", fg: "#18181b" }, // Yellow / Gold
  { bg: "#1d7bd8", fg: "#ffffff" }, // Blue
  { bg: "#229a48", fg: "#ffffff" }, // Green
];

export const EMPTY_WHEEL_COLOR = "#5c5c5c";

/**
 * Normalize an angle into [0, 2π).
 */
export function normalizeAngle(angle) {
  return ((angle % TWO_PI) + TWO_PI) % TWO_PI;
}

/**
 * Return the color object for slice `index` out of `total` slices.
 * Ensures the last slice never shares the same color as slice 0 when total > 1.
 */
export function getSliceColor(index, total) {
  if (total > 1 && index === total - 1 && index % SLICE_PALETTE.length === 0) {
    return SLICE_PALETTE[2]; // Blue separates final slice from Red slice 0
  }
  return SLICE_PALETTE[index % SLICE_PALETTE.length];
}

/**
 * Given wheel `rotation` (radians clockwise) and slice count `total`,
 * return the exact slice index currently underneath the 3 o'clock pointer.
 */
export function getSliceIndexAtPointer(rotation, total) {
  if (total <= 0) return -1;
  if (total === 1) return 0;
  const sliceAngle = TWO_PI / total;
  const relative = normalizeAngle(POINTER_ANGLE - rotation);
  return Math.floor(relative / sliceAngle) % total;
}

/**
 * Compute a final clockwise rotation angle that lands strictly inside `targetIndex`
 * under the 3 o'clock pointer after `extraTurns` full revolutions.
 */
export function computeTargetRotation(
  currentRotation,
  targetIndex,
  total,
  rng = secureRandom
) {
  if (total <= 0 || targetIndex < 0 || targetIndex >= total) {
    return currentRotation;
  }

  const sliceAngle = TWO_PI / total;
  // Keep landing comfortably inside [18%, 82%] of the wedge so edges are never ambiguous
  const safeOffset = (0.18 + rng() * 0.64) * sliceAngle;
  const relativeTarget = targetIndex * sliceAngle + safeOffset;

  const targetMod = normalizeAngle(POINTER_ANGLE - relativeTarget);
  const currentMod = normalizeAngle(currentRotation);
  const forwardDelta = normalizeAngle(targetMod - currentMod);

  const extraTurns = 6 + Math.floor(rng() * 3); // 6, 7, or 8 full rotations
  return currentRotation + extraTurns * TWO_PI + forwardDelta;
}

/**
 * Smooth deceleration curve mimicking a real weighted wheel coming to rest.
 */
function easeOutQuint(t) {
  return 1 - Math.pow(1 - t, 5);
}

/**
 * Truncate label cleanly if needed so long names remain legible inside wedges.
 */
function fitLabelText(ctx, text, maxWidth) {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let truncated = text;
  while (truncated.length > 1 && ctx.measureText(`${truncated}…`).width > maxWidth) {
    truncated = truncated.slice(0, -1);
  }
  return `${truncated}…`;
}

/**
 * Lightweight Web Audio synthesizer for subtle wheel ticks & soft win chime.
 */
class WheelSound {
  constructor() {
    this.ctx = null;
    this.enabled = true;
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
  }

  ensureContext() {
    if (!this.enabled) return null;
    const AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  playTick() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(760, now);
      osc.frequency.exponentialRampToValueAtTime(240, now + 0.032);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.035);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.04);
    } catch {
      // Ignore audio failures gracefully
    }
  }

  playWin() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const notes = [523.25, 659.25, 783.99]; // C5, E5, G5
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        const start = now + i * 0.075;
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.linearRampToValueAtTime(0.07, start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.38);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.4);
      });
    } catch {
      // Ignore audio failures gracefully
    }
  }
}

/**
 * Interactive high-DPI Spin Wheel controller bound to a <canvas> element.
 */
export class SpinWheel {
  constructor(canvas, pointerEl) {
    this.canvas = canvas;
    this.pointerEl = pointerEl || null;
    this.ctx = canvas.getContext("2d");
    this.entries = [];
    this.rotation = 0;
    this.spinning = false;
    this.rafId = null;
    this.tickTimer = null;
    this.sound = new WheelSound();

    this.resize = this.resize.bind(this);
    this.resizeObserver =
      typeof ResizeObserver === "function" ? new ResizeObserver(this.resize) : null;
    if (this.resizeObserver && canvas.parentElement) {
      this.resizeObserver.observe(canvas.parentElement);
    }
    window.addEventListener("resize", this.resize);
    this.resize();
  }

  setSoundEnabled(enabled) {
    this.sound.setEnabled(enabled);
  }

  setEntries(entries) {
    this.entries = Array.isArray(entries) ? entries.slice() : [];
    this.canvas.classList.toggle("is-empty", this.entries.length === 0);
    this.draw();
  }

  isSpinning() {
    return this.spinning;
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const size = Math.max(120, Math.round(Math.min(rect.width, rect.height) || 420));
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const targetPx = Math.round(size * dpr);

    if (this.canvas.width !== targetPx || this.canvas.height !== targetPx) {
      this.canvas.width = targetPx;
      this.canvas.height = targetPx;
    }
    this.logicalSize = size;
    this.dpr = dpr;
    this.draw();
  }

  draw() {
    const ctx = this.ctx;
    if (!ctx) return;

    const size = this.logicalSize || 420;
    const dpr = this.dpr || 1;
    const cx = size / 2;
    const cy = size / 2;
    const radius = Math.max(40, size / 2 - 4);

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);

    const n = this.entries.length;

    // Empty / exhausted wheel state: solid medium-grey circle with no center hub
    if (n === 0) {
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, TWO_PI);
      ctx.fillStyle = EMPTY_WHEEL_COLOR;
      ctx.fill();
      ctx.restore();
      return;
    }

    const sliceAngle = TWO_PI / n;

    // Draw each wedge
    for (let i = 0; i < n; i += 1) {
      const start = this.rotation + i * sliceAngle;
      const end = start + sliceAngle;
      const color = getSliceColor(i, n);

      ctx.beginPath();
      if (n === 1) {
        ctx.arc(cx, cy, radius, 0, TWO_PI);
      } else {
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, radius, start, end);
        ctx.closePath();
      }
      ctx.fillStyle = color.bg;
      ctx.fill();

      // Subtle anti-seam stroke matching fill so no hairline gaps appear
      if (n > 1) {
        ctx.strokeStyle = "rgba(0, 0, 0, 0.08)";
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      // Radial label
      const mid = start + sliceAngle / 2;
      const hubRadius = Math.max(16, radius * 0.105);
      const outerPad = Math.max(22, radius * 0.145);
      const innerPad = hubRadius + 12;
      const maxTextWidth = Math.max(28, radius - outerPad - innerPad);

      // Compute responsive font size based on slice count and radius
      const arcPerSlice = radius * 0.62 * sliceAngle;
      const baseFont =
        n === 1
          ? radius * 0.13
          : Math.min(radius * 0.092, Math.max(11, arcPerSlice * 0.56));
      const fontSize = Math.round(Math.max(10, Math.min(baseFont, 26)));

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(mid);

      ctx.font = `700 ${fontSize}px "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
      ctx.fillStyle = color.fg;
      ctx.textBaseline = "middle";

      if (n === 1) {
        ctx.textAlign = "center";
        ctx.fillText(
          fitLabelText(ctx, this.entries[i].name, radius * 0.72),
          radius * 0.45,
          0
        );
      } else {
        ctx.textAlign = "right";
        ctx.fillText(
          fitLabelText(ctx, this.entries[i].name, maxTextWidth),
          radius - outerPad,
          0
        );
      }

      ctx.restore();
    }

    // Crisp outer rim ring
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, TWO_PI);
    ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
    ctx.lineWidth = 2;
    ctx.stroke();

    // Solid white center hub matching the video reference
    const hubRadius = Math.max(18, radius * 0.105);
    ctx.beginPath();
    ctx.arc(cx, cy, hubRadius, 0, TWO_PI);
    ctx.fillStyle = "#f7f7f9";
    ctx.fill();

    ctx.restore();
  }

  pulsePointer() {
    if (!this.pointerEl) return;
    this.pointerEl.classList.add("is-ticking");
    clearTimeout(this.tickTimer);
    this.tickTimer = setTimeout(() => {
      this.pointerEl.classList.remove("is-ticking");
    }, 65);
  }

  /**
   * Spin smoothly and deterministically to land on `targetIndex`.
   * Returns a Promise resolving to the verified winner index under the pointer.
   */
  spinTo(targetIndex, { durationMs = 4600 } = {}) {
    if (this.spinning || this.entries.length === 0) {
      return Promise.resolve(-1);
    }

    this.spinning = true;
    this.canvas.classList.add("is-spinning");
    // Prime Web Audio context inside the user gesture turn
    this.sound.ensureContext();

    const n = this.entries.length;
    const startRotation = this.rotation;
    const finalRotation = computeTargetRotation(startRotation, targetIndex, n);
    const totalDelta = finalRotation - startRotation;
    const startTime = performance.now();
    let lastSliceIndex = getSliceIndexAtPointer(startRotation, n);

    return new Promise((resolve) => {
      const tick = (now) => {
        const elapsed = now - startTime;
        const progress = Math.min(1, Math.max(0, elapsed / durationMs));
        const eased = easeOutQuint(progress);

        this.rotation = startRotation + totalDelta * eased;
        this.draw();

        const currentSlice = getSliceIndexAtPointer(this.rotation, n);
        if (n > 1 && currentSlice !== lastSliceIndex) {
          lastSliceIndex = currentSlice;
          this.sound.playTick();
          this.pulsePointer();
        }

        if (progress < 1) {
          this.rafId = requestAnimationFrame(tick);
        } else {
          // Final exact landing + independent verification against pointer geometry
          this.rotation = finalRotation;
          this.draw();
          const verifiedIndex = getSliceIndexAtPointer(this.rotation, n);
          this.spinning = false;
          this.canvas.classList.remove("is-spinning");
          this.sound.playWin();
          resolve(verifiedIndex);
        }
      };

      this.rafId = requestAnimationFrame(tick);
    });
  }

  destroy() {
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    clearTimeout(this.tickTimer);
    if (this.resizeObserver) this.resizeObserver.disconnect();
    window.removeEventListener("resize", this.resize);
  }
}

/**
 * Subtle, tasteful confetti celebration burst drawn on an overlay canvas.
 */
export function launchConfettiBurst(canvas) {
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const width = window.innerWidth;
  const height = window.innerHeight;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = width * dpr;
  canvas.height = height * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const colors = ["#d92136", "#f7d046", "#1d7bd8", "#229a48", "#f5f5f7"];
  const pieces = Array.from({ length: 48 }, () => ({
    x: width * (0.28 + Math.random() * 0.24),
    y: height * 0.44,
    vx: (Math.random() - 0.5) * 11,
    vy: -Math.random() * 10 - 4,
    size: 5 + Math.random() * 5,
    color: colors[Math.floor(Math.random() * colors.length)],
    rot: Math.random() * TWO_PI,
    vrot: (Math.random() - 0.5) * 0.25,
    life: 1,
  }));

  let raf = null;
  const start = performance.now();

  const frame = (now) => {
    const t = (now - start) / 1400;
    ctx.clearRect(0, 0, width, height);

    let alive = false;
    for (const p of pieces) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.34;
      p.vx *= 0.99;
      p.rot += p.vrot;
      p.life = Math.max(0, 1 - t);

      if (p.life > 0) {
        alive = true;
        ctx.save();
        ctx.globalAlpha = p.life;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.65);
        ctx.restore();
      }
    }

    if (alive) {
      raf = requestAnimationFrame(frame);
    } else {
      ctx.clearRect(0, 0, width, height);
      if (raf) cancelAnimationFrame(raf);
    }
  };

  raf = requestAnimationFrame(frame);
}
