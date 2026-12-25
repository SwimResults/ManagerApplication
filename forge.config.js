const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { FusesPlugin } = require('@electron-forge/plugin-fuses');
const { FuseV1Options, FuseVersion } = require('@electron/fuses');

// macOS signing and notarization (docs/releases.md, "macOS"). Set by CI when the Apple secrets exist:
//   APPLE_SIGN_IDENTITY  "Developer ID Application: …" certificate in the keychain → signed with hardened runtime
//   APPLE_API_KEY (path to the .p8), APPLE_API_KEY_ID, APPLE_API_ISSUER → also notarized
// Without them the app is signed ad hoc: it runs, but macOS asks to confirm it once (Privacy & Security → Open Anyway).
const signIdentity = process.env.APPLE_SIGN_IDENTITY;
const notarize = signIdentity && process.env.APPLE_API_KEY && process.env.APPLE_API_KEY_ID && process.env.APPLE_API_ISSUER;

module.exports = {
  packagerConfig: {
    asar: true,
    name: 'SwimResultsManager',
    executableName: 'SwimResultsManager',
    // app icon (SwimResults logo): Forge adds .ico (Windows) / .icns (macOS); source and how to regenerate: electron/icons/README.md
    icon: 'electron/icons/icon',
    appBundleId: 'de.swimresults.manager',
    appCategoryType: 'public.app-category.sports',
    // only what runs: main.js, electron/, the Angular build and node_modules (the renderer also uses window.require)
    ignore: [
      /^\/electron\/.*\.test\.js$/,
      /^\/(src|docs|scripts|public|\.angular|\.github|\.vscode|\.idea|dist-release)(\/|$)/,
      /^\/dist\/(?!swim-results-manager(\/|$))/,
      /^\/(tsconfig[^/]*\.json|angular\.json|AGENTS\.md|CLAUDE\.md|README\.md|LICENSE|\.editorconfig|\.gitignore)$/,
      // signing material lying around locally must never end up in the app
      /\.(p12|p8|cer|certSigningRequest|mobileprovision|keychain-db)$/i,
    ],
    // universal macOS app (Intel + Apple Silicon): serialport's prebuild is already x64+arm64, identical in both halves
    osxUniversal: {
      x64ArchFiles: '**/node_modules/@serialport/bindings-cpp/prebuilds/darwin-x64+arm64/*.node',
    },
    ...(signIdentity ? {osxSign: {identity: signIdentity}} : {}),
    ...(notarize ? {
      osxNotarize: {
        appleApiKey: process.env.APPLE_API_KEY,
        appleApiKeyId: process.env.APPLE_API_KEY_ID,
        appleApiIssuer: process.env.APPLE_API_ISSUER,
      },
    } : {}),
  },
  // macOS: serialport ships an N-API prebuild for x64+arm64; rebuilding it per arch breaks the universal merge
  rebuildConfig: process.platform === 'darwin' ? {onlyModules: []} : {},
  hooks: {
    // Unsigned macOS builds: ad-hoc signature over the merged app, so it starts on Apple Silicon
    // (the fuses below change the binaries, which invalidates Electron's own ad-hoc signature).
    postPackage: async (_config, {platform, outputPaths}) => {
      if (platform !== 'darwin' || signIdentity) return;
      for (const dir of outputPaths) {
        const app = path.join(dir, 'SwimResultsManager.app');
        execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], {stdio: 'inherit'});
      }
    },
  },
  makers: [
    {
      name: '@electron-forge/maker-squirrel',
      config: {
        setupIcon: 'electron/icons/icon.ico',
      },
    },
    {
      name: '@electron-forge/maker-dmg',
      platforms: ['darwin'],
      config: {format: 'ULFO', icon: 'electron/icons/icon.icns'},
    },
    {
      name: '@electron-forge/maker-deb',
      config: {},
    },
    {
      name: '@electron-forge/maker-rpm',
      config: {},
    },
  ],
  plugins: [
    {
      name: '@electron-forge/plugin-auto-unpack-natives',
      config: {},
    },
    // Fuses are used to enable/disable various Electron functionality
    // at package time, before code signing the application
    new FusesPlugin({
      version: FuseVersion.V1,
      // macOS: the universal app is signed once after both arches are merged (osxSign or postPackage), not per arch
      resetAdHocDarwinSignature: false,
      [FuseV1Options.RunAsNode]: false,
      [FuseV1Options.EnableCookieEncryption]: true,
      [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
      [FuseV1Options.EnableNodeCliInspectArguments]: false,
      [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
      [FuseV1Options.OnlyLoadAppFromAsar]: true,
    }),
  ],
};
