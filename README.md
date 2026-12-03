# Stylepeek Partner (판매자·미용실용 앱)

- 앱 ID: `com.ylcompany.stylepeek.partner` · 이름: Stylepeek Partner
- 화면: [haircut-helper-360shot](https://github.com/choisunfriend/haircut-helper-360shot) 을 빌드 때 가져와 넣음 (`scripts/prepare-www.mjs`)
- 판매자 로그인·푸시: `scripts/partner.js` → 쇼핑몰 `POST /api/seller/login`, `POST/DELETE /api/seller/push`
- 빌드: Codemagic `codemagic.yaml`
  - 안드로이드: 워크플로 "Stylepeek Partner APK" → `app-release.apk`
  - iOS: 워크플로 "Stylepeek Partner iOS" → App Store Connect(TestFlight) 업로드

## 처음 한 번
1. `android/app/google-services.json` — Firebase 콘솔(패키지명 com.ylcompany.stylepeek.partner)에서 받은 파일을 여기에 올리기
2. Codemagic → Code signing identities → Android keystores → 키스토어 업로드, Reference 이름 `stylepeek_partner_keystore`
   ⚠ 키스토어·비밀번호를 잃어버리면 같은 앱으로 업데이트를 못 함(새 앱으로 다시 설치해야 함) — 안전한 곳에 따로 보관

## iOS (App Store) — 처음 한 번
1. **Apple Developer** (developer.apple.com, 연 $99)
   - Certificates, Identifiers & Profiles → Identifiers → `+` → App IDs → 번들 ID `com.ylcompany.stylepeek-partner`, **Push Notifications** 체크
   - Keys → `+` → **Apple Push Notifications service (APNs)** 체크 → `.p8` 파일 받기(한 번만 받을 수 있음 · 따로 보관) · Key ID 메모
2. **App Store Connect** (appstoreconnect.apple.com)
   - 나의 앱 → `+` 신규 앱 → iOS · 이름 Stylepeek Partner · 번들 ID 위와 같게 · SKU 아무거나(예: stylepeek-partner)
   - 앱 정보의 **Apple ID**(숫자 10자리)를 `codemagic.yaml` 의 `APP_STORE_APPLE_ID` 에 넣기
   - 사용자 및 액세스 → 통합 → App Store Connect API → 키 생성(권한 **App Manager**) → `.p8` · Issuer ID · Key ID
3. **Codemagic** → Team settings → Integrations → Developer Portal → 위 API 키 연결, 이름 `stylepeek_asc`
   (인증서·프로비저닝 프로파일은 빌드할 때 Codemagic 이 자동으로 만듦)
4. **Firebase** 콘솔(안드로이드와 같은 프로젝트)
   - 앱 추가 → iOS → 번들 ID `com.ylcompany.stylepeek-partner` → `GoogleService-Info.plist` 받아서 이 저장소 `ios/App/App/GoogleService-Info.plist` 로 올리기
   - 프로젝트 설정 → 클라우드 메시징 → Apple 앱 구성 → APNs 인증 키에 1번의 `.p8` · Key ID · Team ID 올리기
   ⚠ 이게 없으면 iOS 로 푸시가 안 옴(서버는 안드로이드와 똑같이 FCM 으로 보냄 → iOS 는 앱이 FCM 토큰을 받아 서버에 등록)
5. Codemagic → Start new build → **Stylepeek Partner iOS** → 끝나면 TestFlight 에 올라감
6. App Store Connect → 앱 → 스크린샷(6.9"/6.5" iPhone)·설명·개인정보 처리방침 URL·**심사용 판매자 데모 계정**(이메일·비밀번호) 입력 → 빌드 선택 → 심사 제출

### iOS 참고
- iOS 번들 ID는 `com.ylcompany.stylepeek-partner`(하이픈) · 안드로이드 패키지명은 `com.ylcompany.stylepeek.partner`(점) — 서로 다름
- 프로젝트: `ios/App/App.xcodeproj` (Capacitor 7 · Swift Package Manager · CocoaPods 없음) · Firebase Messaging 은 SPM 으로 받음
- Mac 에서 직접 열 때: `npm ci && npm run sync:ios` 후 `npx cap open ios`
- 카메라·사진 권한 문구: `ios/App/App/Info.plist` · 푸시 권한: `ios/App/App/App.entitlements`
- 아이콘: `ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png` (1024×1024, 투명 없음) — 안드로이드 아이콘을 키운 것이라 조금 흐릿함, 원본 1024 이미지가 있으면 바꾸기
- 심사 주의: 앱이 거의 웹 화면이면 4.2(최소 기능) 반려가 날 수 있음 → 심사 메모에 「판매자 전용 앱 · 카메라로 헤어스타일 3D 촬영 · 예약/판매 푸시 알림」을 적고 데모 계정을 꼭 주기
