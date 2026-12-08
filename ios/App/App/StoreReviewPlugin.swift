import Capacitor
import StoreKit
import UIKit

/// Оценка в App Store (src/native/rateApp.ts): системное окно StoreKit поверх приложения.
/// Покажет ли его iOS, решает система (не больше 3 раз за 365 дней; в TestFlight — никогда, в отладочной
/// сборке из Xcode — всегда). Оценил ли человек, узнать нельзя. launched — окно запрошено.
/// Регистрируется в MainViewController.
@objc(StoreReviewPlugin)
public class StoreReviewPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "StoreReviewPlugin"
    public let jsName = "StoreReview"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "requestReview", returnType: CAPPluginReturnPromise),
    ]

    @objc func requestReview(_ call: CAPPluginCall) {
        Task { @MainActor in
            let active = UIApplication.shared.connectedScenes.first { $0.activationState == .foregroundActive } as? UIWindowScene
            guard let scene = self.bridge?.viewController?.view.window?.windowScene ?? active else {
                call.resolve(["launched": false])
                return
            }
            AppStore.requestReview(in: scene)
            call.resolve(["launched": true])
        }
    }
}
