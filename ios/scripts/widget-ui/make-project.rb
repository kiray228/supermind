# Отдельный маленький проект Xcode с UI-тестом виджетов (ios/scripts/widget-ui/WidgetUITests.swift).
# Без приложения-цели: тест управляет экраном «Домой» (com.apple.springboard) и уже установленным SuperMind
# (app.twomind.mindmap), поэтому приложение собирается отдельно и не пересобирается из-за правок теста.
# Запускается в CI (.github/workflows/widget-ui.yml); в репозиторий проект не попадает.
# Использование: ruby ios/scripts/widget-ui/make-project.rb <папка-проекта>
require 'xcodeproj'
require 'fileutils'

dir = File.expand_path(ARGV[0] || 'widget-ui-project')
FileUtils.mkdir_p(dir)
FileUtils.cp(File.join(__dir__, 'WidgetUITests.swift'), dir)

path = File.join(dir, 'WidgetUI.xcodeproj')
FileUtils.rm_rf(path)
project = Xcodeproj::Project.new(path)
target = project.new_target(:ui_test_bundle, 'WidgetUITests', :ios, '17.0', nil, :swift)
ref = project.main_group.new_reference('WidgetUITests.swift')
target.add_file_references([ref])
target.build_configurations.each do |c|
  s = c.build_settings
  s['PRODUCT_BUNDLE_IDENTIFIER'] = 'app.twomind.widgetuitests'
  s['PRODUCT_NAME'] = '$(TARGET_NAME)'
  s['SWIFT_VERSION'] = '5.0'
  s['GENERATE_INFOPLIST_FILE'] = 'YES'
  s['IPHONEOS_DEPLOYMENT_TARGET'] = '17.0'
  s['TARGETED_DEVICE_FAMILY'] = '1,2'
  s['CODE_SIGN_STYLE'] = 'Manual'
  s['CODE_SIGN_IDENTITY'] = '-'
  s['DEVELOPMENT_TEAM'] = ''
  s['SDKROOT'] = 'iphoneos'
end
project.save

scheme = Xcodeproj::XCScheme.new
scheme.add_build_target(target)
scheme.add_test_target(target)
scheme.save_as(path, 'WidgetUITests', true)
puts "Готово: #{path}"
