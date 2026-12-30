import { useEffect, useRef } from "react";

// Project the three visible faces of a subdivided cube. Each tile can
// pivot around its own axis, independently of the camera easing.
export function Intelligence({ night }: { night: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!,
      ctx = canvas.getContext("2d")!;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)");
    const size = 9,
      side = 1 / size;
    let x = 0,
      y = 0,
      u = 0,
      v = 0,
      frame = 0,
      px = -2,
      py = -2;
    const tiles = Array.from({ length: 3 * size * size }, (_, k) => ({
      i: k % size,
      j: Math.floor(k / size) % size,
      f: Math.floor(k / (size * size)),
      start: -1000,
      inside: false,
    }));
    function paint(t: number) {
      frame = 0;
      x += (u - x) * 0.1;
      y += (v - y) * 0.1;
      let moving = Math.abs(u - x) + Math.abs(v - y) > 0.001;
      const a = 0.74 + x * 0.25,
        b = 0.53 - y * 0.17;
      const ca = Math.cos(a),
        sa = Math.sin(a),
        cb = Math.cos(b),
        sb = Math.sin(b);
      const proj = (X: number, Y: number, Z: number) => [
        0.5 + 0.56 * (ca * X - sa * Z),
        0.5 + 0.56 * (cb * Y + sb * (sa * X + ca * Z)),
      ];
      ctx.clearRect(0, 0, 1, 1);
      for (const tile of tiles) {
        const { i, j, f } = tile;
        const A = (i + 0.5) * side - 0.5,
          B = (j + 0.5) * side - 0.5;
        const face = (l: number, m: number, h: number) =>
          f === 0
            ? proj(A + l, -0.5 - h, B + m)
            : f === 1
              ? proj(A + l, B + m, 0.5 + h)
              : proj(0.5 + h, B + m, A + l);
        const [cx, cy] = face(0, 0, 0),
          d = Math.hypot(cx - px, cy - py);
        if (d < 0.115 && !tile.inside && t - tile.start > 520)
          tile.start = t + d * 420;
        tile.inside = d < 0.115;
        const phase = Math.min(1, Math.max(0, (t - tile.start) / 540));
        const angle = Math.PI * phase;
        if (phase < 1) moving = true;
        const lift = Math.sin(angle) * 0.052;
        const shade =
          [54, 13, 32][f] +
          Math.round(10 * (1 - j / size) + 5 * Math.sin(i + j * 0.4));
        const gray = night ? 253 - shade : shade;
        ctx.fillStyle =
          phase > 0.22 && phase < 0.8
            ? night
              ? "#555"
              : "#bbb"
            : "rgb(" + gray + "," + gray + "," + gray + ")";
        ctx.beginPath();
        for (let k = 0; k < 4; k++) {
          const l = (k === 0 || k === 3 ? -1 : 1) * side * 0.47,
            m = (k < 2 ? -1 : 1) * side * 0.47;
          const [X, Y] = face(
            l * Math.cos(angle),
            m,
            l * Math.sin(angle) + lift,
          );
          if (k === 0) ctx.moveTo(X, Y);
          else ctx.lineTo(X, Y);
        }
        ctx.closePath();
        ctx.fill();
      }
      if (moving) frame = requestAnimationFrame(paint);
    }
    function draw() {
      if (!frame) frame = requestAnimationFrame(paint);
    }
    function resize() {
      const w = Math.round(canvas.clientWidth * Math.min(devicePixelRatio, 2));
      canvas.width = canvas.height = w;
      ctx.setTransform(w, 0, 0, w, 0, 0);
      draw();
    }
    function move(e: PointerEvent) {
      if (reduce.matches) return;
      const r = canvas.getBoundingClientRect();
      px = (e.clientX - r.left) / r.width;
      py = (e.clientY - r.top) / r.height;
      u = (px - 0.5) * 2;
      v = (py - 0.5) * 2;
      draw();
    }
    function reset() {
      u = v = 0;
      px = py = -2;
      draw();
    }
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    canvas.addEventListener("pointermove", move);
    canvas.addEventListener("pointerdown", move);
    canvas.addEventListener("pointerleave", reset);
    canvas.addEventListener("pointercancel", reset);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerdown", move);
      canvas.removeEventListener("pointerleave", reset);
      canvas.removeEventListener("pointercancel", reset);
    };
  }, [night]);
  return <canvas ref={ref} aria-hidden="true" className="voxel" />;
}
