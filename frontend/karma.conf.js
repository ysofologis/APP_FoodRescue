// Karma configuration for `npm test` (ng test).
// Uses headless Chromium; CHROME_BIN may override the binary path.
process.env.CHROME_BIN =
  process.env.CHROME_BIN ||
  ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser']
    .find((c) => require('fs').existsSync(c)) ||
  'google-chrome';

module.exports = function (config) {
  config.set({
    basePath: '',
    frameworks: ['jasmine', '@angular-devkit/build-angular'],
    plugins: [
      require('karma-jasmine'),
      require('karma-chrome-launcher'),
      require('@angular-devkit/build-angular/plugins/karma'),
    ],
    client: {
      jasmine: { random: false },
      clearContext: false,
    },
    reporters: ['progress'],
    browsers: ['ChromeHeadlessNoSandbox'],
    customLaunchers: {
      // CI containers and this dev host run as a user without userns
      // namespaces for the sandbox; --no-sandbox is the standard
      // ChromeHeadless workaround for local test execution.
      ChromeHeadlessNoSandbox: {
        base: 'ChromeHeadless',
        flags: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'],
      },
    },
    singleRun: true,
    autoWatch: false,
    restartOnFileChange: false,
  });
};
