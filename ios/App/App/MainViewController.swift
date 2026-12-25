import Capacitor
import UIKit

/// Окно приложения: подключает свои плагины, которых нет среди пакетов Capacitor (речь, виджеты, календарь, будильник, оценка в App Store)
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
        bridge?.registerPluginInstance(StoreReviewPlugin())
        bridge?.registerPluginInstance(SmCalendarPlugin())
        bridge?.registerPluginInstance(SmAlarmPlugin())
    }
}
