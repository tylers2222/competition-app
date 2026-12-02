// The native fingerprint keys the iOS build cache in CI
// (.github/workflows/maestro.yml). It should change only when the native
// build can change. Docs: https://docs.expo.dev/versions/v58.0.0/sdk/fingerprint/

// npm ci runs these scripts, and one of them could patch native code in
// node_modules, so they stay in the fingerprint. Every other script (start,
// lint, test, backend:*) cannot change the native build.
const INSTALL_SCRIPTS = new Set([
  'preinstall',
  'install',
  'postinstall',
  'prepublish',
  'preprepare',
  'prepare',
  'postprepare',
]);

/** @type {import('expo/fingerprint').Config} */
const config = {
  // An explicit sourceSkips replaces the preset's skips, so this lists the
  // default 'balanced' preset's skips and adds GitIgnore: .gitignore does not
  // change the native build.
  sourceSkips: [
    'PackageJsonAndroidAndIosScriptsIfNotContainRun',
    'ExpoConfigVersions',
    'ExpoConfigRuntimeVersionIfString',
    'EasJson',
    'Easignore',
    'AutolinkingConfigPaths',
    'GitIgnore',
  ],
  fileHookTransform: (source, chunk) => {
    if (source.type !== 'contents' || source.id !== 'packageJson:scripts' || chunk == null) {
      return chunk;
    }

    const scripts = JSON.parse(String(chunk));

    const kept = Object.fromEntries(
      Object.entries(scripts).filter(([name]) => INSTALL_SCRIPTS.has(name)),
    );

    return JSON.stringify(kept);
  },
};

module.exports = config;
