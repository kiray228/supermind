import AuthenticationServices
import Capacitor
import CryptoKit
import Foundation
import LocalAuthentication

/// Системное на iPhone (src/native/system.ts): вход по Face ID / Touch ID вместо кода-пароля и событие 'pending' —
/// Siri, Spotlight или кнопка Пункта управления положили действие в очередь, пока приложение открыто.
/// Вход в аккаунт (src/store/sso.ts): системное окно «Войти с Apple» и окно входа на сайте (Google) с возвратом
/// по supermind:// — ASWebAuthenticationSession, без встроенного браузера.
/// Регистрируется в MainViewController.
@objc(SmSystemPlugin)
public class SmSystemPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "SmSystemPlugin"
    public let jsName = "SmSystem"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "biometricAvailable", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "biometricVerify", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "appleSignIn", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "webAuth", returnType: CAPPluginReturnPromise),
    ]

    private var observer: NSObjectProtocol?
    /// идёт вход с Apple — ответ этому вызову
    private var appleCall: CAPPluginCall?
    /// окно входа на сайте держим, пока оно открыто
    private var webSession: ASWebAuthenticationSession?

    override public func load() {
        observer = NotificationCenter.default.addObserver(forName: SmPending.changed, object: nil, queue: .main) { [weak self] _ in
            self?.notifyListeners("pending", data: [:], retainUntilConsumed: true)
        }
    }

    deinit {
        if let observer { NotificationCenter.default.removeObserver(observer) }
    }

    private static func kind(_ ctx: LAContext) -> String {
        switch ctx.biometryType {
        case .faceID: return "face"
        case .touchID: return "touch"
        default:
            if #available(iOS 17.0, *), ctx.biometryType == .opticID { return "optic" }
            return ""
        }
    }

    /// Можно ли войти по Face ID / Touch ID; kind — что именно стоит на телефоне
    @objc func biometricAvailable(_ call: CAPPluginCall) {
        let ctx = LAContext()
        var error: NSError?
        let ok = ctx.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: &error)
        call.resolve(["available": ok, "kind": Self.kind(ctx)])
    }

    /// Системное окно Face ID / Touch ID: ok = true — подтверждено; отмена или «Ввести код» — ok = false (код в приложении)
    @objc func biometricVerify(_ call: CAPPluginCall) {
        let ctx = LAContext()
        // кнопка после неудачной попытки — ввести код-пароль приложения, а не код телефона
        ctx.localizedFallbackTitle = call.getString("negative") ?? ""
        let reason = call.getString("subtitle").flatMap { $0.isEmpty ? nil : $0 } ?? call.getString("title") ?? "SuperMind"
        var error: NSError?
        guard ctx.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: &error) else {
            call.resolve(["ok": false, "error": error?.localizedDescription ?? "unavailable"])
            return
        }
        ctx.evaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, localizedReason: reason) { ok, err in
            var r: [String: Any] = ["ok": ok]
            if let err { r["error"] = err.localizedDescription }
            call.resolve(r)
        }
    }

    // MARK: - Вход в аккаунт

    /// «Войти с Apple»: системное окно. nonce — исходный, в запрос идёт его sha256 (сервер сверит с токеном).
    /// Ответ: idToken, имя (только при первом входе), cancelled — человек закрыл окно
    @objc func appleSignIn(_ call: CAPPluginCall) {
        guard let nonce = call.getString("nonce"), !nonce.isEmpty else {
            call.reject("nonce")
            return
        }
        DispatchQueue.main.async {
            self.appleCall?.resolve(["cancelled": true])
            self.appleCall = call
            let request = ASAuthorizationAppleIDProvider().createRequest()
            request.requestedScopes = [.fullName, .email]
            request.nonce = SHA256.hash(data: Data(nonce.utf8)).map { String(format: "%02x", $0) }.joined()
            let controller = ASAuthorizationController(authorizationRequests: [request])
            controller.delegate = self
            controller.presentationContextProvider = self
            controller.performRequests()
        }
    }

    /// Вход на сайте провайдера: окно Safari поверх приложения, ответ — адрес возврата supermind://sso?…
    @objc func webAuth(_ call: CAPPluginCall) {
        guard let raw = call.getString("url"), let url = URL(string: raw), url.scheme == "https" else {
            call.reject("bad url")
            return
        }
        let scheme = call.getString("scheme") ?? "supermind"
        DispatchQueue.main.async {
            let session = ASWebAuthenticationSession(url: url, callbackURLScheme: scheme) { [weak self] callback, error in
                self?.webSession = nil
                if let callback {
                    call.resolve(["url": callback.absoluteString])
                } else if let err = error as? ASWebAuthenticationSessionError, err.code == .canceledLogin {
                    call.resolve(["cancelled": true])
                } else {
                    call.resolve(["cancelled": true, "error": error?.localizedDescription ?? ""])
                }
            }
            session.presentationContextProvider = self
            // общий с Safari вход в Google: не вводить пароль заново
            session.prefersEphemeralWebBrowserSession = false
            self.webSession = session
            if !session.start() {
                self.webSession = nil
                call.resolve(["cancelled": true, "error": "start"])
            }
        }
    }
}

extension SmSystemPlugin: ASAuthorizationControllerDelegate, ASAuthorizationControllerPresentationContextProviding, ASWebAuthenticationPresentationContextProviding {
    private func anchor() -> ASPresentationAnchor {
        bridge?.viewController?.view.window ?? UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first ?? ASPresentationAnchor()
    }

    public func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor { anchor() }

    public func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor { anchor() }

    public func authorizationController(controller: ASAuthorizationController, didCompleteWithAuthorization authorization: ASAuthorization) {
        guard let call = appleCall else { return }
        appleCall = nil
        guard let cred = authorization.credential as? ASAuthorizationAppleIDCredential,
              let data = cred.identityToken, let token = String(data: data, encoding: .utf8) else {
            call.resolve(["cancelled": true, "error": "no token"])
            return
        }
        var r: [String: Any] = ["idToken": token]
        if let n = cred.fullName {
            let name = [n.givenName, n.familyName].compactMap { $0 }.joined(separator: " ").trimmingCharacters(in: .whitespaces)
            if !name.isEmpty { r["name"] = name }
        }
        call.resolve(r)
    }

    public func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
        guard let call = appleCall else { return }
        appleCall = nil
        let cancelled = (error as? ASAuthorizationError)?.code == .canceled
        call.resolve(["cancelled": true, "error": cancelled ? "" : error.localizedDescription])
    }
}
