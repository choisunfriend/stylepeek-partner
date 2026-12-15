// prepare-www.mjs (2026-12-01) — haircut-helper-360shot 을 판매자 앱 화면(www/)으로
//  1) 360shot 저장소 복사(.git·개발 파일 제외)
//  2) (2026-12-15) CDN 라이브러리·글꼴을 node_modules 에서 www/vendor/ 로 복사하고 주소를 바꿈 → 인터넷 없이도 열림
//     MediaPipe 모델은 빌드 서버에서 내려받아 www/vendor/models/ 에 넣음(실패하면 원래 주소 유지)
//     — 손님 앱(stylepeek-ios/scripts/prepare-www.mjs)과 같은 방식
//  3) index.html 끝에 partner.js(판매자 로그인·푸시)·native-agent-link.js(에이전트 링크) 넣기, 분석 스크립트 제거
// 사용: node scripts/prepare-www.mjs <360shot 경로>   (기본 ../haircut-helper-360shot)
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const SRC = path.resolve(process.argv[2] || path.join(ROOT, '..', 'haircut-helper-360shot'));
const WWW = path.join(ROOT, 'www');
const NM = path.join(ROOT, 'node_modules');
const log = (...a) => console.log('[prepare-www]', ...a);

if (!fs.existsSync(path.join(SRC, 'index.html'))) { console.error('360shot 저장소를 찾지 못함: ' + SRC); process.exit(1); }
fs.rmSync(WWW, { recursive: true, force: true });
fs.cpSync(SRC, WWW, { recursive: true, filter: (p) => !/[\\/](\.git|\.github|node_modules|tools)([\\/]|$)/.test(p) && !/\.(md|mp4)$/i.test(p) });
log('복사', SRC, '→', WWW);

const V = path.join(WWW, 'vendor');
const cp = (from, to) => { fs.mkdirSync(path.dirname(path.join(V, to)), { recursive: true }); fs.copyFileSync(path.join(NM, from), path.join(V, to)); };

// ---- 라이브러리 ----
const LIBS = [
  ['three/build/three.min.js', 'three/three.min.js', 'https://cdn.jsdelivr.net/npm/three@0.128.0/build/three.min.js'],
  ['three/examples/js/loaders/MTLLoader.js', 'three/MTLLoader.js', 'https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/loaders/MTLLoader.js'],
  ['three/examples/js/loaders/OBJLoader.js', 'three/OBJLoader.js', 'https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/loaders/OBJLoader.js'],
  ['three/examples/js/loaders/GLTFLoader.js', 'three/GLTFLoader.js', 'https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/loaders/GLTFLoader.js'],
  ['three/examples/js/loaders/DRACOLoader.js', 'three/DRACOLoader.js', 'https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/loaders/DRACOLoader.js'],
  ['@mediapipe/tasks-vision/vision_bundle.mjs', 'mediapipe/vision_bundle.mjs', null],
];
const REWRITE = [];   // [원래 문자열, 새 문자열]
for (const [from, to, url] of LIBS) { cp(from, to); if (url) REWRITE.push([url, 'vendor/' + to]); }
for (const f of fs.readdirSync(path.join(NM, '@mediapipe/tasks-vision/wasm'))) cp('@mediapipe/tasks-vision/wasm/' + f, 'mediapipe/wasm/' + f);
for (const f of ['draco_decoder.wasm', 'draco_wasm_wrapper.js']) cp('three/examples/js/libs/draco/' + f, 'three/draco/' + f);
REWRITE.unshift(['https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/libs/draco/', 'vendor/three/draco/']);
// tasks-vision: wasm 경로(더 긴 문자열)를 먼저 바꾸고, import(...) 를 앱 안 파일로
REWRITE.unshift(['https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.9/wasm', 'vendor/mediapipe/wasm']);
REWRITE.push(["import('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.9')", "import('./vendor/mediapipe/vision_bundle.mjs')"]);

// ---- 글꼴 ----
const FD = path.join(V, 'fonts'); fs.mkdirSync(FD, { recursive: true });
const fontFiles = [
  ['@fontsource-variable/fraunces/files/fraunces-latin-opsz-normal.woff2', 'Fraunces', '400 600'],
  ['@fontsource/inter/files/inter-latin-400-normal.woff2', 'Inter', '400'],
  ['@fontsource/inter/files/inter-latin-500-normal.woff2', 'Inter', '500'],
  ['@fontsource/inter/files/inter-latin-600-normal.woff2', 'Inter', '600'],
  ['@fontsource/inter/files/inter-latin-700-normal.woff2', 'Inter', '700'],
  ['@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2', 'JetBrains Mono', '400'],
  ['@fontsource/jetbrains-mono/files/jetbrains-mono-latin-500-normal.woff2', 'JetBrains Mono', '500'],
];
let css = '';
for (const [f, fam, w] of fontFiles) {
  const b = path.basename(f); fs.copyFileSync(path.join(NM, f), path.join(FD, b));
  css += `@font-face{font-family:'${fam}';font-style:normal;font-weight:${w};font-display:swap;src:url(${b}) format('woff2');}\n`;
}
fs.writeFileSync(path.join(FD, 'fonts.css'), css);

// ---- 모델(빌드 서버에서 내려받음) ----
const MODELS = [
  ['https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task', 'models/face_landmarker.task'],
  ['https://storage.googleapis.com/mediapipe-models/image_segmenter/hair_segmenter/float32/1/hair_segmenter.tflite', 'models/hair_segmenter.tflite'],
  ['https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task', 'models/pose_landmarker_lite.task'],
  ['https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite', 'models/selfie_segmenter.tflite'],
];
const dl = (url, out) => { fs.mkdirSync(path.dirname(out), { recursive: true }); execSync(`curl -fsSL --retry 3 -o "${out}" "${url}"`, { stdio: 'inherit' }); };
for (const [url, to] of MODELS) {
  try { dl(url, path.join(V, to)); REWRITE.push([url, 'vendor/' + to]); log('모델', to); }
  catch (e) { log('⚠ 모델 내려받기 실패 — 원래 주소를 씀:', url); }
}

// ---- 판매자 앱 스크립트 ----
fs.copyFileSync(path.join(ROOT, 'scripts', 'partner.js'), path.join(WWW, 'partner.js'));
// (2026-12-15) AI 에이전트 링크로 앱이 열리면 앱 안 index.html?from=agent&… 로 넘김(360shot2 의 61·63 이 입혀 보기·AR 글래스 영상 보내기)
fs.copyFileSync(path.join(ROOT, 'scripts', 'native-agent-link.js'), path.join(WWW, 'native-agent-link.js'));

// ---- 주소 바꾸기 ----
const files = [path.join(WWW, 'index.html'), ...fs.readdirSync(path.join(WWW, 'js')).filter((f) => f.endsWith('.js')).map((f) => path.join(WWW, 'js', f))];
let n = 0;
for (const f of files) {
  let s = fs.readFileSync(f, 'utf8'), o = s;
  for (const [a, b] of REWRITE) s = s.split(a).join(b);
  if (f.endsWith('index.html')) {
    s = s.replace(/<link[^>]+fonts\.googleapis\.com[^>]*>/g, '<link rel="stylesheet" href="vendor/fonts/fonts.css">');
    s = s.replace(/<link[^>]+fonts\.gstatic\.com[^>]*>/g, '');
    s = s.replace(/<script[^>]*goatcounter[^>]*>\s*<\/script>/g, '');   // 분석 스크립트 제거
    if (!s.includes('partner.js')) s = s.replace('</body>', '<script src="partner.js"></script>\n</body>');
    if (!s.includes('native-agent-link.js')) s = s.replace('</body>', '<script src="native-agent-link.js"></script>\n</body>');
  }
  if (s !== o) { fs.writeFileSync(f, s); n++; }
}
log('주소 바꾼 파일', n, '· partner.js·native-agent-link.js 넣음');

// 남은 외부 주소 보고(쇼핑몰·서버 주소는 남는 게 정상)
const left = new Set();
for (const f of files) for (const m of fs.readFileSync(f, 'utf8').matchAll(/https:\/\/[a-z0-9.-]+\.[a-z]{2,}/gi)) left.add(m[0]);
log('남은 외부 주소:', [...left].sort().join(' '));
