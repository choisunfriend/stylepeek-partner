// prepare-www.mjs (2026-12-01) — haircut-helper-360shot 을 판매자 앱 화면(www/)으로
//  1) 360shot 저장소 복사(.git·개발 파일 제외)
//  2) index.html 끝에 partner.js(판매자 로그인·푸시) 넣기
// 사용: node scripts/prepare-www.mjs <360shot 경로>   (기본 ../haircut-helper-360shot)
// 360shot 의 CDN 라이브러리·글꼴은 그대로 인터넷에서 받음(판매자 앱은 늘 온라인이라 가정)
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const SRC = path.resolve(process.argv[2] || path.join(ROOT, '..', 'haircut-helper-360shot'));
const WWW = path.join(ROOT, 'www');
const log = (...a) => console.log('[prepare-www]', ...a);

if (!fs.existsSync(path.join(SRC, 'index.html'))) { console.error('360shot 저장소를 찾지 못함: ' + SRC); process.exit(1); }
fs.rmSync(WWW, { recursive: true, force: true });
fs.cpSync(SRC, WWW, { recursive: true, filter: (p) => !/[\\/](\.git|\.github|node_modules|tools)([\\/]|$)/.test(p) && !/\.(md|mp4)$/i.test(p) });
log('복사', SRC, '→', WWW);

fs.copyFileSync(path.join(ROOT, 'scripts', 'partner.js'), path.join(WWW, 'partner.js'));
const idx = path.join(WWW, 'index.html');
let html = fs.readFileSync(idx, 'utf8');
if (!html.includes('partner.js')) html = html.replace('</body>', '<script src="partner.js"></script>\n</body>');
// (2026-12-15) AI 에이전트 링크로 앱이 열리면 앱 안 index.html?from=agent&… 로 넘김(360shot2 의 61·63 이 입혀 보기·AR 글래스 영상 보내기)
fs.copyFileSync(path.join(ROOT, 'scripts', 'native-agent-link.js'), path.join(WWW, 'native-agent-link.js'));
if (!html.includes('native-agent-link.js')) html = html.replace('</body>', '<script src="native-agent-link.js"></script>\n</body>');
html = html.replace(/<script[^>]*goatcounter[^>]*>\s*<\/script>/g, '');   // 분석 스크립트 제거
fs.writeFileSync(idx, html);
log('partner.js 넣음');
