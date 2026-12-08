import Capacitor
import UIKit

/// Окно приложения: подключает свои плагины, которых нет среди пакетов Capacitor (речь, виджеты)
class MainViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(SpeechRecognitionPlugin())
        bridge?.registerPluginInstance(WidgetBridgePlugin())
        bridge?.registerPluginInstance(FocusLivePlugin())
        bridge?.registerPluginInstance(TextScanPlugin())
        bridge?.registerPluginInstance(AppIconPlugin())
        bridge?.registerPluginInstance(SmSystemPlugin())
        bridge?.registerPluginInstance(SpotlightPlugin())
        bridge?.registerPluginInstance(FocusGuardPlugin())
        hideScrollEdgeEffects()
    }

    /// iOS 26 сам затемняет и размывает края прокрутки WebView под системными отступами — на Mac (приложение
    /// для iPad в окне) это серая полупрозрачная полоса поверх нижней панели. Свои панели-«стекло» у нас уже есть.
    private func hideScrollEdgeEffects() {
        guard let scroll = webView?.scrollView else { return }
        if #available(iOS 26.0, *) {
            scroll.topEdgeEffect.isHidden = true
            scroll.bottomEdgeEffect.isHidden = true
            scroll.leftEdgeEffect.isHidden = true
            scroll.rightEdgeEffect.isHidden = true
        }
    }

    /// на Mac полоска «домой» не нужна — прячем её (на iPhone и iPad оставляем как есть)
    override var prefersHomeIndicatorAutoHidden: Bool {
        ProcessInfo.processInfo.isiOSAppOnMac
    }
}
