const path = require("node:path");
const { createRequire } = require("node:module");

// Resolve plugin Babel dari konteks `nativewind` / `babel-preset-expo` agar kompatibel dengan
// Bun isolated workspace linker tanpa mengubah linker root monorepo.
const presetExpoRequire = createRequire(require.resolve("babel-preset-expo"));
const nativewindRequire = createRequire(require.resolve("nativewind/package.json"));
const cssInteropRequire = createRequire(
  nativewindRequire.resolve("react-native-css-interop/package.json"),
);

function resolvePlugin(name) {
  for (const r of [require, cssInteropRequire, nativewindRequire, presetExpoRequire]) {
    try {
      return r.resolve(name);
    } catch {
      // coba resolver berikutnya
    }
  }
  return path.isAbsolute(name) ? name : name;
}

module.exports = (api) => {
  api.cache(true);
  const nwPreset = require("nativewind/babel")();
  const nwPlugins = (nwPreset.plugins || []).filter(Boolean).map((entry) => {
    if (typeof entry === "string") return resolvePlugin(entry);
    if (Array.isArray(entry) && typeof entry[0] === "string") {
      return [resolvePlugin(entry[0]), ...entry.slice(1)];
    }
    return entry;
  });

  return {
    presets: [[require.resolve("babel-preset-expo"), { jsxImportSource: "nativewind" }]],
    plugins: nwPlugins,
  };
};
