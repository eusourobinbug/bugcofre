Pod::Spec.new do |s|
  s.name           = 'AfterHoursFileProtection'
  s.version        = '1.0.0'
  s.summary        = 'Exclui o cofre do AfterHours do backup do iOS e aplica Data Protection.'
  s.description    = s.summary
  s.author         = 'AfterHours'
  s.homepage       = 'https://docs.expo.dev/modules/'
  s.license        = { :type => 'UNLICENSED' }
  s.platforms      = { :ios => '15.1' }
  s.source         = { :git => '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = '**/*.{h,m,mm,swift}'
end
