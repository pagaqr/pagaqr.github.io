// Fondo de la página: una matriz de módulos de QR dibujada en WebGL con Three.js.
// Los shaders están escritos a mano. Mientras bajas, los módulos pasan de azul (cobro esperando)
// a verde (pago comprobado); una línea de escaneo recorre la pantalla y el cursor enciende los cercanos.
// GSAP lleva el avance del scroll en window.fondoScroll (0 arriba, 1 al final).
import {
  WebGLRenderer, Scene, OrthographicCamera, Mesh, PlaneGeometry, ShaderMaterial, Vector2, Color,
} from "./vendor/three.pagaqr.min.js";

const canvas = document.getElementById("fondo");
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

const vertexShader = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  precision highp float;

  uniform vec2 uRes;      // tamaño del lienzo en pixeles
  uniform float uTime;    // segundos
  uniform float uCell;    // tamaño de cada módulo en pixeles
  uniform float uScroll;  // 0 arriba, 1 al final de la página
  uniform vec2 uMouse;    // cursor, de 0 a 1
  uniform float uHover;   // 1 si el cursor está sobre la página
  uniform vec3 uBg;
  uniform vec3 uBlue;
  uniform vec3 uCyan;
  uniform vec3 uGreen;

  varying vec2 vUv;

  // Ruido barato y estable por celda.
  float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  // Cuadrado de un módulo, con su separación y bordes suaves.
  float module(vec2 f, float size) {
    vec2 d = abs(f - 0.5);
    float edge = 1.5 / uCell;
    return 1.0 - smoothstep(size - edge, size, max(d.x, d.y));
  }

  void main() {
    vec2 px = vUv * uRes;
    // La matriz sube un poco más despacio que el contenido: da profundidad al bajar.
    vec2 grid = px / uCell + vec2(0.0, uScroll * uRes.y / uCell * 0.6);
    vec2 id = floor(grid);
    vec2 f = fract(grid);

    float h = hash(id);
    // Cada módulo cambia de estado a su propio ritmo, como un QR que se vuelve a generar.
    float beat = floor(uTime * (0.08 + h * 0.12) + h * 13.0);
    float on = step(0.58, hash(id + beat));

    // Línea de escaneo que baja por la pantalla.
    float scanY = 1.0 - fract(uTime * 0.07);
    float scan = exp(-pow((vUv.y - scanY) * 7.0, 2.0));

    // El cursor enciende los módulos cercanos.
    vec2 m = uMouse * uRes;
    float md = length(px - m) / uRes.y;
    float glow = exp(-md * md * 22.0) * uHover;

    // Más presencia arriba y al centro, casi nada en las orillas, para que el texto se lea.
    vec2 c = (vUv - vec2(0.5, 0.78)) * vec2(1.0, 1.5);
    float mask = smoothstep(0.95, 0.05, length(c)) * 0.75 + 0.25;

    float lit = on * (0.07 + scan * 0.16) + glow * (0.12 + on * 0.4);
    float alpha = module(f, 0.38) * lit * (mask + glow * 0.8);

    // De azul a verde según el avance: el pedido pasa de pendiente a pagado.
    float paid = smoothstep(0.45, 0.95, uScroll);
    vec3 tint = mix(uBlue, uCyan, scan * 0.8);
    tint = mix(tint, uGreen, paid * (0.35 + 0.65 * hash(id + 7.0)));

    // Rejilla muy tenue entre módulos.
    vec2 gl = abs(f - 0.5);
    float line = smoothstep(0.5 - 1.0 / uCell, 0.5, max(gl.x, gl.y)) * 0.035 * mask;

    vec3 color = uBg + vec3(line) + tint * alpha;
    gl_FragColor = vec4(color, 1.0);
  }
`;

function start() {
  let renderer;
  try {
    renderer = new WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: "low-power" });
  } catch {
    return; // Sin WebGL se queda el fondo de CSS.
  }
  const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  renderer.setPixelRatio(dpr);

  const uniforms = {
    uRes: { value: new Vector2() },
    uTime: { value: 0 },
    uCell: { value: 28 },
    uScroll: { value: 0 },
    uMouse: { value: new Vector2(0.5, 0.7) },
    uHover: { value: 0 },
    uBg: { value: new Color("#05070c") },
    uBlue: { value: new Color("#0a84ff") },
    uCyan: { value: new Color("#5ac8fa") },
    uGreen: { value: new Color("#34c759") },
  };
  // Los colores de la página están en sRGB; el shader los usa tal cual.
  for (const key of ["uBg", "uBlue", "uCyan", "uGreen"]) uniforms[key].value.convertLinearToSRGB();

  const scene = new Scene();
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const material = new ShaderMaterial({ vertexShader, fragmentShader, uniforms, depthTest: false, depthWrite: false });
  scene.add(new Mesh(new PlaneGeometry(2, 2), material));

  const resize = () => {
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setSize(w, h, false);
    uniforms.uRes.value.set(w * dpr, h * dpr);
    uniforms.uCell.value = (w < 640 ? 22 : 28) * dpr;
  };
  resize();
  addEventListener("resize", resize);

  const mouse = new Vector2(0.5, 0.7);
  addEventListener("pointermove", (e) => {
    mouse.set(e.clientX / innerWidth, 1 - e.clientY / innerHeight);
    uniforms.uHover.value = e.pointerType === "mouse" ? 1 : 0;
  }, { passive: true });
  document.documentElement.addEventListener("pointerleave", () => { uniforms.uHover.value = 0; });

  document.documentElement.classList.add("webgl");

  const draw = (t) => {
    uniforms.uTime.value = t / 1000;
    uniforms.uScroll.value = window.fondoScroll ?? 0;
    uniforms.uMouse.value.lerp(mouse, 0.12);
    renderer.render(scene, camera);
  };

  if (reduced) {
    // Con movimiento reducido, una sola imagen fija que se vuelve a dibujar al cambiar de tamaño.
    draw(0);
    addEventListener("resize", () => draw(0));
    return;
  }

  let raf = 0;
  const loop = (t) => { draw(t); raf = requestAnimationFrame(loop); };
  const run = () => { if (!raf && !document.hidden) raf = requestAnimationFrame(loop); };
  const stop = () => { cancelAnimationFrame(raf); raf = 0; };
  document.addEventListener("visibilitychange", () => (document.hidden ? stop() : run()));
  run();
}

if (canvas) start();
