import UIKit
import Capacitor

// (2026-11-30) Xcode 27(iOS 27 SDK)로 빌드한 앱은 UIScene 생명주기가 없으면 실행되자마자 꺼짐
//   ("UIScene life cycle is required for apps built with this SDK")
// Capacitor 8.5 는 이걸 기본으로 넣었지만 이 앱은 Capacitor 7 — 같은 일을 직접 함:
//   · 화면(window)은 지금처럼 Main.storyboard 의 CAPBridgeViewController 를 씀 (Info.plist 의 UISceneStoryboardFile)
//   · 씬을 쓰면 iOS 가 앱 주소 · 유니버설 링크를 AppDelegate 가 아니라 여기로 보내므로, 예전 AppDelegate 와 똑같이 ApplicationDelegateProxy 로 넘김
//   · (2026-12-08) Partner 앱에도 같은 수정 — 손님 앱(stylepeek-ios)에서 옮김 · 푸시 토큰 처리는 그대로 AppDelegate 에서
class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard scene is UIWindowScene else { return }
        // 앱이 꺼져 있다가 주소로 열린 경우 — 처음 연결될 때 같이 들어옴
        if let ctx = connectionOptions.urlContexts.first {
            openURL(ctx.url, ctx.options)
        }
        if let activity = connectionOptions.userActivities.first {
            continueActivity(activity)
        }
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        for ctx in URLContexts { openURL(ctx.url, ctx.options) }
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        continueActivity(userActivity)
    }

    private func openURL(_ url: URL, _ o: UIScene.OpenURLOptions) {
        var options: [UIApplication.OpenURLOptionsKey: Any] = [:]
        if let s = o.sourceApplication { options[.sourceApplication] = s }
        if let a = o.annotation { options[.annotation] = a }
        options[.openInPlace] = o.openInPlace
        _ = ApplicationDelegateProxy.shared.application(UIApplication.shared, open: url, options: options)
    }

    private func continueActivity(_ activity: NSUserActivity) {
        _ = ApplicationDelegateProxy.shared.application(UIApplication.shared, continue: activity, restorationHandler: { _ in })
    }
}
