const fs = require('fs');
const path = require('path');
const builder = require('electron-builder');
const { NsisTarget } = require('app-builder-lib/out/targets/nsis/NsisTarget');
const { UninstallerReader } = require('app-builder-lib/out/targets/nsis/nsisUtil');
const wine = require('app-builder-lib/out/wine');

/**
 * Wraps NSIS uninstaller extraction so builds still succeed when Windows Smart App Control
 * blocks spawning the freshly generated unsigned temporary uninstaller-stub executable.
 * Also auto-detects Windows Authenticode signing certificate (`CSC_LINK` or local `cert.pfx`).
 */
async function buildWindowsInstaller() {
  const localCertPath = path.join(__dirname, 'cert.pfx');
  if (!process.env.CSC_LINK && fs.existsSync(localCertPath)) {
    process.env.CSC_LINK = localCertPath;
  }
  if (!process.env.CSC_KEY_PASSWORD && process.env.DESKTOP_CERT_PASSWORD) {
    process.env.CSC_KEY_PASSWORD = process.env.DESKTOP_CERT_PASSWORD;
  }
  const hasCert = Boolean(process.env.CSC_LINK && process.env.CSC_KEY_PASSWORD);
  console.log(
    hasCert
      ? '[desktop-build] Authenticode signing enabled via CSC_LINK / cert.pfx'
      : '[desktop-build] Building unsigned installer (set CSC_LINK & CSC_KEY_PASSWORD or place apps/desktop/cert.pfx to sign)',
  );
  const originalExecWine = wine.execWine;

  const originalComputeScript = NsisTarget.prototype.computeScriptAndSignUninstaller;
  NsisTarget.prototype.computeScriptAndSignUninstaller = async function patchedCompute(
    defines,
    commands,
    installerPath,
    sharedHeader,
    archs,
  ) {
    const uninstallerPath = path.join(
      this.outDir,
      `__uninstaller-${this.name}-${this.packager.appInfo.sanitizedName}.exe`,
    );

    wine.execWine = async (file, file64 = null, appArgs = [], options = {}) => {
      try {
        return await originalExecWine(file, file64, appArgs, options);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (message.includes('UNKNOWN') || message.includes('EPERM') || message.includes('EACCES')) {
          console.warn(
            `[desktop-build] Falling back to pure-JS UninstallerReader because spawning unsigned temp stub failed (${message})`,
          );
          await UninstallerReader.exec(file, uninstallerPath);
          return '';
        }
        throw error;
      }
    };

    try {
      return await originalComputeScript.call(this, defines, commands, installerPath, sharedHeader, archs);
    } finally {
      wine.execWine = originalExecWine;
    }
  };

  try {
    const artifacts = await builder.build({
      targets: builder.Platform.WINDOWS.createTarget(['nsis'], builder.Arch.x64),
      projectDir: __dirname,
    });
    console.log('[desktop-build] Built installer artifacts:', artifacts);
  } finally {
    NsisTarget.prototype.computeScriptAndSignUninstaller = originalComputeScript;
    wine.execWine = originalExecWine;
  }
}

buildWindowsInstaller().catch((error) => {
  console.error('[desktop-build] Failed:', error);
  process.exit(1);
});
