# Stylepeek Partner (판매자·미용실용 앱)

- 앱 ID: `com.ylcompany.stylepeek.partner` · 이름: Stylepeek Partner
- 화면: [haircut-helper-360shot](https://github.com/choisunfriend/haircut-helper-360shot) 을 빌드 때 가져와 넣음 (`scripts/prepare-www.mjs`)
- 판매자 로그인·푸시: `scripts/partner.js` → 쇼핑몰 `POST /api/seller/login`, `POST/DELETE /api/seller/push`
- 빌드: Codemagic `codemagic.yaml` → 워크플로 "Stylepeek Partner APK" → `app-release.apk`

## 처음 한 번
1. `android/app/google-services.json` — Firebase 콘솔(패키지명 com.ylcompany.stylepeek.partner)에서 받은 파일을 여기에 올리기
2. Codemagic → Code signing identities → Android keystores → 키스토어 업로드, Reference 이름 `stylepeek_partner_keystore`
   ⚠ 키스토어·비밀번호를 잃어버리면 같은 앱으로 업데이트를 못 함(새 앱으로 다시 설치해야 함) — 안전한 곳에 따로 보관
