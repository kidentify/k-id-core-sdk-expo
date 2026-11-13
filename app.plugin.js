/* global require, module */
const { withEntitlementsPlist } = require('expo/config-plugins')

module.exports = function withKidCore(config) {
  return withEntitlementsPlist(config, (config) => {
    // kai-api accepts only a production App Attest for a live key, and a test key never attests.
    config.modResults['com.apple.developer.devicecheck.appattest-environment'] = 'production'
    config.modResults['com.apple.developer.declared-age-range'] = true
    return config
  })
}
