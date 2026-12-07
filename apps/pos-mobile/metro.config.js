const fs = require("node:fs");
const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");
const { withNativeWind } = require("nativewind/metro");

const projectRoot = __dirname;
const monorepoRoot = path.resolve(projectRoot, "../..");

// Teruskan `PUBLIC_WEB_BASE_URL` dari root `app/.env` ke `EXPO_PUBLIC_PUBLIC_WEB_BASE_URL`
// apabila belum diset eksplisit di `apps/pos-mobile/.env` atau shell.
function loadRootEnvFallback() {
  const rootEnvPath = path.resolve(monorepoRoot, ".env");
  if (!fs.existsSync(rootEnvPath)) return;
  try {
    const parsed = {};
    const content = fs.readFileSync(rootEnvPath, "utf8");
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;
      const eqIdx = line.indexOf("=");
      if (eqIdx <= 0) continue;
      const key = line.slice(0, eqIdx).trim();
      let val = line.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      parsed[key] = val;
    }
    if (!process.env.EXPO_PUBLIC_PUBLIC_WEB_BASE_URL) {
      const fromRoot = parsed.EXPO_PUBLIC_PUBLIC_WEB_BASE_URL || parsed.PUBLIC_WEB_BASE_URL;
      if (fromRoot) {
        process.env.EXPO_PUBLIC_PUBLIC_WEB_BASE_URL = fromRoot;
      }
    }
    if (!process.env.EXPO_PUBLIC_API_BASE_URL && parsed.EXPO_PUBLIC_API_BASE_URL) {
      process.env.EXPO_PUBLIC_API_BASE_URL = parsed.EXPO_PUBLIC_API_BASE_URL;
    }
  } catch {
    // Abaikan jika root .env tidak dapat dibaca
  }
}

loadRootEnvFallback();

const config = getDefaultConfig(projectRoot);

// Dukung Bun Workspaces monorepo (@kopdes/shared, @kopdes/ui, @kopdes/api-client)
config.watchFolders = [monorepoRoot];
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, "node_modules"),
  path.resolve(monorepoRoot, "node_modules"),
];
config.resolver.unstable_enablePackageExports = true;

// Izinkan import internal ber-ekstensi `.ts` pada packages/shared & packages/api-client
const defaultResolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (
    (moduleName.startsWith("./") || moduleName.startsWith("../")) &&
    (moduleName.endsWith(".ts") || moduleName.endsWith(".tsx"))
  ) {
    const stripped = moduleName.replace(/\.tsx?$/, "");
    if (defaultResolveRequest) {
      return defaultResolveRequest(context, stripped, platform);
    }
    return context.resolveRequest(context, stripped, platform);
  }
  if (defaultResolveRequest) {
    return defaultResolveRequest(context, moduleName, platform);
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = withNativeWind(config, { input: "./global.css" });
