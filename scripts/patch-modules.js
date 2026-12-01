const fs = require('fs');
const path = require('path');

const mjsPath = path.join(__dirname, '..', 'node_modules', '@ai-sdk', 'provider-utils', 'dist', 'index.mjs');
const jsPath = path.join(__dirname, '..', 'node_modules', '@ai-sdk', 'provider-utils', 'dist', 'index.js');

function patchFile(file) {
  if (fs.existsSync(file)) {
    const content = fs.readFileSync(file, 'utf8');
    // Replace the problematic importNodeModule implementation
    const updated = content.replace(/function importNodeModule\(id\) \{\s*return import\(id\);\s*\}/g, 'function importNodeModule(id) { return Promise.reject(new Error("Dynamic import not supported in Metro")); }');
    if (updated !== content) {
      fs.writeFileSync(file, updated, 'utf8');
      console.log('Patched @ai-sdk/provider-utils:', path.basename(file));
    }
  }
}

patchFile(mjsPath);
patchFile(jsPath);

// Patch expo metro-runtime LogContext null-safety
const logContextPath = path.join(__dirname, '..', 'node_modules', '@expo', 'metro-runtime', 'src', 'error-overlay', 'Data', 'LogContext.tsx');
if (fs.existsSync(logContextPath)) {
  const content = fs.readFileSync(logContextPath, 'utf8');
  const updated = content.replace(/logs: raw\.logs\.map/g, 'logs: (raw.logs || []).map');
  if (updated !== content) {
    fs.writeFileSync(logContextPath, updated, 'utf8');
    console.log('Patched @expo/metro-runtime LogContext.tsx');
  }
}

// Patch toolkit-sdk agent.js to allow fetch and api overrides
const sdkAgentPaths = [
  path.join(__dirname, '..', 'node_modules', '@rork-ai', 'toolkit-sdk', 'lib', 'module', 'agent.js'),
  path.join(__dirname, '..', 'node_modules', '@rork-ai', 'toolkit-sdk', 'lib', 'commonjs', 'agent.js')
];

for (const p of sdkAgentPaths) {
  if (fs.existsSync(p)) {
    let content = fs.readFileSync(p, 'utf8');
    content = content.replace(
      /transport: new (?:_ai\.)?DefaultChatTransport\(\{[\s\S]*?fetch: expoFetch,[\s\S]*?api: AGENT_URL,/g,
      'transport: options.transport || new DefaultChatTransport({ fetch: options.fetch || expoFetch, api: options.api || AGENT_URL,'
    );
    // Also patch for commonjs which might not have _ai. or expoFetch
    content = content.replace(
      /transport: new (?:_ai\.)?DefaultChatTransport\(\{\s*fetch: (?:_fetch\.)?fetch,\s*api: AGENT_URL,/g,
      'transport: options.transport || new DefaultChatTransport({ fetch: options.fetch || expoFetch, api: options.api || AGENT_URL,'
    );
    
    // More generic replace just in case
    content = content.replace(
      /transport: new (.*?)\.DefaultChatTransport\(\{([\s\S]*?)fetch: (.*?),([\s\S]*?)api: (.*?),/g,
      'transport: options.transport || new $1.DefaultChatTransport({$2fetch: options.fetch || $3,$4api: options.api || $5,'
    );

    fs.writeFileSync(p, content, 'utf8');
    console.log('Patched', p);
  }
}

// Patch agent.d.ts
const dtsPath = path.join(__dirname, '..', 'node_modules', '@rork-ai', 'toolkit-sdk', 'lib', 'typescript', 'src', 'agent.d.ts');
if (fs.existsSync(dtsPath)) {
  let content = fs.readFileSync(dtsPath, 'utf8');
  if (!content.includes('fetch?:')) {
    content = content.replace(
      /useRorkAgent<T extends Record<string, Tool<z.ZodType>>>\(options: Omit<UseChatOptions<UIMessage>, "transport"> & \{/g,
      'useRorkAgent<T extends Record<string, Tool<z.ZodType>>>(options: Omit<UseChatOptions<UIMessage>, "transport"> & { fetch?: any; api?: string; '
    );
    fs.writeFileSync(dtsPath, content, 'utf8');
    console.log('Patched', dtsPath);
  }
}

// Patch image-size to maintain compatibility with Metro string file paths
const imageSizeCjsPath = path.join(__dirname, '..', 'node_modules', 'image-size', 'dist', 'cjs', 'lookup.js');
if (fs.existsSync(imageSizeCjsPath)) {
  let content = fs.readFileSync(imageSizeCjsPath, 'utf8');
  if (!content.includes('typeof input === \'string\'')) {
    content = content.replace(
      'function imageSize(input) {',
      'function imageSize(input) {\n    if (typeof input === \'string\') {\n        input = require(\'fs\').readFileSync(input);\n    }'
    );
    fs.writeFileSync(imageSizeCjsPath, content, 'utf8');
    console.log('Patched', imageSizeCjsPath);
  }
}

// Patch metro Assets.js to safely read file before imageSize
const metroAssetsPath = path.join(__dirname, '..', 'node_modules', 'metro', 'src', 'Assets.js');
if (fs.existsSync(metroAssetsPath)) {
  let content = fs.readFileSync(metroAssetsPath, 'utf8');
  if (content.includes(': assetInfo.files[0];')) {
    content = content.replace(
      ': assetInfo.files[0];',
      ': _fs.default.readFileSync(assetInfo.files[0]);'
    );
    fs.writeFileSync(metroAssetsPath, content, 'utf8');
    console.log('Patched', metroAssetsPath);
  }
}

// Patch image-size index.js to maintain CommonJS default function compatibility
const imageSizeIndexPath = path.join(__dirname, '..', 'node_modules', 'image-size', 'dist', 'cjs', 'index.js');
if (fs.existsSync(imageSizeIndexPath)) {
  let content = fs.readFileSync(imageSizeIndexPath, 'utf8');
  if (!content.includes('module.exports = lookup_1.imageSize;')) {
    content += '\nmodule.exports = lookup_1.imageSize;\nmodule.exports.default = lookup_1.imageSize;\nmodule.exports.imageSize = lookup_1.imageSize;\nmodule.exports.disableTypes = lookup_1.disableTypes;\nmodule.exports.types = types_1.types;\nmodule.exports.__esModule = true;\n';
    fs.writeFileSync(imageSizeIndexPath, content, 'utf8');
    console.log('Patched', imageSizeIndexPath);
  }
}

// Create comprehensive shims for expo-router/internal/* for full compatibility with @expo/router-server
const expoRouterDir = path.join(__dirname, '..', 'node_modules', 'expo-router');
if (fs.existsSync(expoRouterDir)) {
  const internalDir = path.join(expoRouterDir, 'internal');
  if (!fs.existsSync(internalDir)) {
    fs.mkdirSync(internalDir, { recursive: true });
  }

  function createShim(name, code) {
    const filePath = path.join(internalDir, name + '.js');
    const dirPath = path.join(internalDir, name);
    const indexPath = path.join(dirPath, 'index.js');
    fs.writeFileSync(filePath, code, 'utf8');
    if (!fs.existsSync(dirPath)) {
      fs.mkdirSync(dirPath, { recursive: true });
    }
    fs.writeFileSync(indexPath, code, 'utf8');
    console.log('Created shim', filePath);
  }

  // 1. expo-router/internal/static
  createShim('static', `"use strict";
// Auto-generated shim for expo-router/internal/static compatibility
const renderStatic = require('../build/static/renderStaticContent');
module.exports = {
  ...renderStatic,
  default: renderStatic,
  registerStaticRootComponent: (Component, props) => {
    try {
      const { AppRegistry } = require('react-native-web');
      return AppRegistry.getApplication('App', { initialProps: props });
    } catch (e) {
      return { element: null, getStyleElement: () => null };
    }
  },
  InnerRoot: ({ children }) => children,
};
`);

  // 2. expo-router/internal/routing
  createShim('routing', `"use strict";
// Auto-generated shim for expo-router/internal/routing compatibility
const getRoutesMod = require('../build/getRoutes');
const getRoutesCoreMod = require('../build/getRoutesCore');
const getReactNavigationConfigMod = require('../build/getReactNavigationConfig');
const matchersMod = require('../build/matchers');
const sortRoutesMod = require('../build/sortRoutes');
const loadStaticParamsMod = require('../build/loadStaticParamsAsync');

module.exports = {
  ...getRoutesMod,
  ...getRoutesCoreMod,
  ...getReactNavigationConfigMod,
  ...matchersMod,
  ...sortRoutesMod,
  ...loadStaticParamsMod,
  getRoutes: getRoutesMod.getRoutes || getRoutesCoreMod.getRoutes,
  getRoutesCore: getRoutesCoreMod.getRoutesCore || getRoutesCoreMod.getRoutes,
  getExactRoutes: getRoutesMod.getExactRoutes || getRoutesMod.getRoutes,
  generateDynamic: getRoutesMod.generateDynamic,
  extrapolateGroups: getRoutesMod.extrapolateGroups,
  getReactNavigationConfig: getReactNavigationConfigMod.getReactNavigationConfig,
  getReactNavigationScreensConfig: getReactNavigationConfigMod.getReactNavigationScreensConfig,
  loadStaticParamsAsync: loadStaticParamsMod.loadStaticParamsAsync,
  matchGroupName: matchersMod.matchGroupName,
  matchDynamicName: matchersMod.matchDynamicName,
  getContextKey: matchersMod.getContextKey,
  removeSupportedExtensions: matchersMod.removeSupportedExtensions,
  isTypedRoute: matchersMod.isTypedRoute,
  sortRoutes: sortRoutesMod.sortRoutes,
};
module.exports.default = module.exports;
`);

  // 3. expo-router/internal/utils
  createShim('utils', `"use strict";
// Auto-generated shim for expo-router/internal/utils compatibility
const urlUtils = require('../build/utils/url');
module.exports = {
  ...urlUtils,
  shouldLinkExternally: urlUtils.shouldLinkExternally || (() => false),
};
module.exports.default = module.exports;
`);

  // 4. expo-router/internal/server
  createShim('server', `"use strict";
// Auto-generated shim for expo-router/internal/server compatibility
module.exports = {
  ServerDocument: ({ children }) => children,
};
module.exports.default = module.exports;
`);

  // 5. expo-router/internal/rsc
  createShim('rsc', `"use strict";
// Auto-generated shim for expo-router/internal/rsc compatibility
module.exports = {
  decodeActionId: (id) => id,
  Children: ({ children }) => children,
  LOCATION_ID: 'location',
  PARAM_KEY_SKIP: 'skip',
  SHOULD_SKIP_ID: 'should_skip',
  ServerRouter: ({ children }) => children,
  Slot: ({ children }) => children,
  getComponentIds: () => [],
  getInputString: () => '',
  parseInputString: () => ({}),
};
module.exports.default = module.exports;
`);

  // 6. expo-router/internal/testing
  createShim('testing', `"use strict";
module.exports = {
  requireContext: () => () => null,
  inMemoryContext: () => () => null,
};
module.exports.default = module.exports;
`);
}

// Recursively find and patch any @expo/router-server instance if present
function findAndPatchRouterServer(currentDir) {
  if (!fs.existsSync(currentDir)) return;
  try {
    const entries = fs.readdirSync(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules' || entry.name === '@expo' || entry.name === 'expo' || entry.name === '@expo/cli' || entry.name === 'router-server' || entry.name === 'build' || entry.name === 'static' || entry.name === 'node') {
          findAndPatchRouterServer(fullPath);
        }
      } else if (entry.isFile()) {
        // Direct override of @expo/router-server render entrypoints to expo-router
        if (fullPath.includes('@expo') && fullPath.includes('router-server')) {
          if (entry.name === 'render.js' && fullPath.includes('node')) {
            fs.writeFileSync(fullPath, "// Redirected to expo-router native renderer\nmodule.exports = require('expo-router/build/static/renderStaticContent');\n", 'utf8');
            console.log('Redirected router-server render.js at', fullPath);
          } else if (entry.name === 'renderStaticContent.js') {
            fs.writeFileSync(fullPath, "// Redirected to expo-router native renderer\nmodule.exports = require('expo-router/build/static/renderStaticContent');\n", 'utf8');
            console.log('Redirected router-server renderStaticContent.js at', fullPath);
          } else if (entry.name === 'getServerManifest.js' && fullPath.includes('static')) {
            fs.writeFileSync(fullPath, "// Redirected to expo-router getServerManifest\nmodule.exports = require('expo-router/build/static/getServerManifest');\n", 'utf8');
            console.log('Redirected router-server getServerManifest.js at', fullPath);
          } else if (entry.name.endsWith('.js')) {
            let content = fs.readFileSync(fullPath, 'utf8');
            let modified = false;
            if (content.includes('require("expo-router/internal/static")')) {
              content = content.replace(/require\(["']expo-router\/internal\/static["']\)/g, 'require("expo-router/build/static/renderStaticContent")');
              modified = true;
            }
            if (content.includes('require("expo-router/internal/routing")')) {
              content = content.replace(/require\(["']expo-router\/internal\/routing["']\)/g, 'require("expo-router/internal/routing")');
              modified = true;
            }
            if (modified) {
              fs.writeFileSync(fullPath, content, 'utf8');
              console.log('Patched router-server at', fullPath);
            }
          }
        }
      }
    }
  } catch (_err) {
    // Ignore permissions or directory errors
  }
}
const nodeModulesRoot = path.join(__dirname, '..', 'node_modules');
findAndPatchRouterServer(nodeModulesRoot);

// Security patch for braces <=3.0.3 (GHSA-vfj7-8cjw-p6xm: stack-exhaustion DoS via deeply nested patterns)
const bracesParsePath = path.join(__dirname, '..', 'node_modules', 'braces', 'lib', 'parse.js');
if (fs.existsSync(bracesParsePath)) {
  let content = fs.readFileSync(bracesParsePath, 'utf8');
  if (!content.includes('MAX_NESTING_DEPTH')) {
    content = content.replace(
      'let depth = 0;',
      'let depth = 0;\n  const MAX_NESTING_DEPTH = typeof opts.maxDepth === "number" ? opts.maxDepth : 32;'
    );
    content = content.replace(
      'depth++;',
      'depth++;\n      if (depth > MAX_NESTING_DEPTH) { throw new SyntaxError("Brace nesting depth (" + depth + ") exceeds maximum (" + MAX_NESTING_DEPTH + ")"); }'
    );
    fs.writeFileSync(bracesParsePath, content, 'utf8');
    console.log('Patched security guard in', bracesParsePath);
  }
}

// Security patch for node-forge <=1.4.0 (GHSA-86w9-cpqp-85rv: RSA PKCS#1 v1.5 extra nested DigestAlgorithm elements)
const nodeForgeRsaPath = path.join(__dirname, '..', 'node_modules', 'node-forge', 'lib', 'rsa.js');
if (fs.existsSync(nodeForgeRsaPath)) {
  let content = fs.readFileSync(nodeForgeRsaPath, 'utf8');
  if (!content.includes('GHSA-86w9-cpqp-85rv')) {
    content = content.replace(
      "var oid = asn1.derToOid(capture.algorithmIdentifier);",
      "// GHSA-86w9-cpqp-85rv: reject extra nested elements in DigestAlgorithm SEQUENCE\n          if (dinfo && dinfo.value && dinfo.value[0] && Array.isArray(dinfo.value[0].value) && dinfo.value[0].value.length > 2) {\n            throw new Error('ASN.1 RSASSA-PKCS1-v1_5 DigestAlgorithm contains extra unexpected elements.');\n          }\n          var oid = asn1.derToOid(capture.algorithmIdentifier);"
    );
    fs.writeFileSync(nodeForgeRsaPath, content, 'utf8');
    console.log('Patched security guard in', nodeForgeRsaPath);
  }
}

// Patch expo async-require/hmr.ts so lazy bundle loading does not crash or infinite-reload when HMR is disabled (hot=false)
const expoHmrPath = path.join(__dirname, '..', 'node_modules', 'expo', 'src', 'async-require', 'hmr.ts');
if (fs.existsSync(expoHmrPath)) {
  let content = fs.readFileSync(expoHmrPath, 'utf8');
  if (!content.includes('if (!hmrClient) return;')) {
    content = content.replace(
      "registerBundle(requestUrl: string) {\n    assert(hmrClient, 'Expected HMRClient.setup() call at startup.');",
      "registerBundle(requestUrl: string) {\n    if (!hmrClient) return;"
    );
    content = content.replace(
      "if (hmrUnavailableReason != null) {\n    // \"Bundle Splitting – Metro disconnected\"\n    window.location.reload();\n    return;\n  }",
      "if (hmrUnavailableReason != null) {\n    return;\n  }"
    );
    fs.writeFileSync(expoHmrPath, content, 'utf8');
    console.log('Patched HMR disabled guard in', expoHmrPath);
  }
}

// Optimize lucide-react-native ESM entry to only export icons actually imported in the project (reduces Web bundle by ~6.5MB)
const lucideEsmPath = path.join(__dirname, '..', 'node_modules', 'lucide-react-native', 'dist', 'esm', 'lucide-react-native.mjs');
const lucideBackupPath = lucideEsmPath + '.full.bak';
if (fs.existsSync(lucideEsmPath)) {
  if (!fs.existsSync(lucideBackupPath)) {
    fs.copyFileSync(lucideEsmPath, lucideBackupPath);
  }
  const fullLucide = fs.readFileSync(lucideBackupPath, 'utf8');
  const usedIcons = new Set(['Circle', 'HelpCircle', 'Sparkles', 'Folder', 'FileText', 'Wrench', 'Settings']);
  const scanDirs = ['app', 'components', 'providers', 'utils'];
  function scanForLucideImports(dir) {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        scanForLucideImports(full);
      } else if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) {
        const src = fs.readFileSync(full, 'utf8');
        const regex = /import\s*\{([^}]+)\}\s*from\s*['"]lucide-react-native['"]/g;
        let m;
        while ((m = regex.exec(src)) !== null) {
          m[1]
            .split(',')
            .map(s => s.trim().split(/\s+as\s+/)[0].trim())
            .filter(Boolean)
            .forEach(name => usedIcons.add(name));
        }
      }
    }
  }
  for (const d of scanDirs) {
    scanForLucideImports(path.join(__dirname, '..', d));
  }

  const keptLines = [];
  for (const line of fullLucide.split('\n')) {
    if (line.includes('./createLucideIcon.js') || line.includes('./Icon.js')) {
      keptLines.push(line);
      continue;
    }
    const exportMatches = [...line.matchAll(/\bas\s+([A-Za-z0-9_]+)/g)].map(m => m[1]);
    if (exportMatches.some(name => usedIcons.has(name))) {
      keptLines.push(line);
    }
  }
  if (keptLines.length > 10) {
    fs.writeFileSync(lucideEsmPath, keptLines.join('\n') + '\n', 'utf8');
    console.log(`Optimized lucide-react-native ESM entry (${keptLines.length} exports for ${usedIcons.size} used icons)`);
  }
}

// Patch @expo/cli CorsMiddleware.js so Cloud Run (*.run.app), Netlify (*.netlify.app), and reverse-proxy origins do not throw "Unauthorized request from ..."
const corsMiddlewarePath = path.join(__dirname, '..', 'node_modules', '@expo', 'cli', 'build', 'src', 'start', 'server', 'middleware', 'CorsMiddleware.js');
if (fs.existsSync(corsMiddlewarePath)) {
  let content = fs.readFileSync(corsMiddlewarePath, 'utf8');
  if (content.includes('Unauthorized request from') || !content.includes('x-forwarded-host')) {
    const safeCorsBlock = `return (req, res, next)=>{
        if (typeof req.headers.origin === 'string' && req.headers.origin !== 'null') {
            try {
                const { host, hostname } = new URL(req.headers.origin);
                const forwardedHost = req.headers['x-forwarded-host'];
                const isSameOrigin = host === req.headers.host || host === forwardedHost;
                const isLocalhost = _isLocalHostname(hostname);
                if (!isLocalhost || !isSameOrigin) {
                    res.setHeader('Access-Control-Allow-Origin', req.headers.origin);
                    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, PATCH, OPTIONS');
                    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
                }
                maybePreventMetroResetCorsHeader(req, res);
            } catch (_e) {
                // Ignore non-standard origin header values
            }
        }
        // Block MIME-type sniffing.
        res.setHeader('X-Content-Type-Options', 'nosniff');
        next();
    };`;
    content = content.replace(
      /return\s*\(req,\s*res,\s*next\)\s*=>\s*\{[\s\S]*?res\.setHeader\('X-Content-Type-Options',\s*'nosniff'\);\s*next\(\);\s*\};/,
      safeCorsBlock
    );
    fs.writeFileSync(corsMiddlewarePath, content, 'utf8');
    console.log('Patched reverse-proxy CORS middleware in', corsMiddlewarePath);
  }
}

// Clean any leftover transient .bun-tmp-* directories inside node_modules to prevent Metro ENOENT watcher crashes
function cleanBunTmpDirs(dir, depth = 0) {
  if (depth > 3 || !fs.existsSync(dir)) return;
  try {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const fullPath = path.join(dir, entry.name);
      if (entry.name.startsWith('.bun-tmp-')) {
        fs.rmSync(fullPath, { recursive: true, force: true });
      } else if (entry.name.startsWith('@') || depth === 0) {
        cleanBunTmpDirs(fullPath, depth + 1);
      }
    }
  } catch (_e) {
    // Ignore transient fs errors
  }
}
cleanBunTmpDirs(nodeModulesRoot);

// Patch metro-file-map FallbackWatcher / NodeWatcher to ignore ENOENT on transient node_modules directories
const watcherDirs = [
  path.join(__dirname, '..', 'node_modules', 'metro-file-map', 'src', 'watchers'),
];
for (const wDir of watcherDirs) {
  if (fs.existsSync(wDir)) {
    for (const fileName of ['FallbackWatcher.js', 'NodeWatcher.js']) {
      const wFile = path.join(wDir, fileName);
      if (fs.existsSync(wFile)) {
        let wContent = fs.readFileSync(wFile, 'utf8');
        if (!wContent.includes('ENOENT_GUARD_PATCHED')) {
          wContent = wContent.replace(
            /this\.emit\('error',\s*error\)/g,
            "/* ENOENT_GUARD_PATCHED */ (error && (error.code === 'ENOENT' || String(error.message || '').includes('.bun-tmp-')) ? undefined : this.emit('error', error))"
          );
          fs.writeFileSync(wFile, wContent, 'utf8');
        }
      }
    }
  }
}

// Patch expo-server HTTP/Express adapters to avoid unhandled "Error: Premature close" when a client disconnects early
const expoServerAdapters = [
  path.join(__dirname, '..', 'node_modules', 'expo-server', 'build', 'cjs', 'vendor', 'http.js'),
  path.join(__dirname, '..', 'node_modules', 'expo-server', 'build', 'mjs', 'vendor', 'http.js'),
  path.join(__dirname, '..', 'node_modules', 'expo-server', 'build', 'cjs', 'vendor', 'express.js'),
  path.join(__dirname, '..', 'node_modules', 'expo-server', 'build', 'mjs', 'vendor', 'express.js'),
];
for (const adapterPath of expoServerAdapters) {
  if (!fs.existsSync(adapterPath)) continue;
  let content = fs.readFileSync(adapterPath, 'utf8');
  if (content.includes('PREMATURE_CLOSE_GUARD_PATCHED')) continue;

  const isCjs = adapterPath.includes(`${path.sep}cjs${path.sep}`);
  const pipelineLine = isCjs
    ? 'await (0, promises_1.pipeline)(node_stream_1.Readable.fromWeb(expoRes.body), res);'
    : 'await pipeline(Readable.fromWeb(expoRes.body), res);';

  let updated = content.replace(
    /((?:export\s+)?async function respond\(res, expoRes\) \{)/,
    `$1\n    /* PREMATURE_CLOSE_GUARD_PATCHED */\n    if (res.writableEnded || res.destroyed || res.closed) {\n        try { if (expoRes.body && typeof expoRes.body.cancel === 'function') await expoRes.body.cancel(); } catch {}\n        return;\n    }`
  );

  if (updated.includes(pipelineLine)) {
    updated = updated.replace(
      pipelineLine,
      `try {\n            ${pipelineLine}\n        } catch (err) {\n            if (err && (err.code === 'ERR_STREAM_PREMATURE_CLOSE' || err.code === 'ECONNRESET' || err.code === 'EPIPE' || res.destroyed || res.closed)) {\n                return;\n            }\n            throw err;\n        }`
    );
  }

  if (updated !== content) {
    fs.writeFileSync(adapterPath, updated, 'utf8');
  }
}

// Patch @expo/cli MetroBundlerDevServer so dev-mode GET / returns the SPA HTML shell immediately (<50ms)
// instead of blocking 20-30s on cold Node SSR compilation (which causes pre-warm timeouts while keeping /api/* routes intact)
const metroDevServerPath = path.join(
  __dirname,
  '..',
  'node_modules',
  '@expo',
  'cli',
  'build',
  'src',
  'start',
  'server',
  'metro',
  'MetroBundlerDevServer.js',
);
if (fs.existsSync(metroDevServerPath)) {
  const content = fs.readFileSync(metroDevServerPath, 'utf8');
  if (!content.includes('FAST_DEV_HTML_PATCHED')) {
    const targetSnippet = `getStaticPageAsync: async (pathname)=>{
                            // TODO: Add server rendering when RSC is enabled.
                            if (isReactServerComponentsEnabled) {`;
    const replacementSnippet = `getStaticPageAsync: async (pathname)=>{
                            // TODO: Add server rendering when RSC is enabled.
                            if (isReactServerComponentsEnabled || process.env.EXPO_FAST_DEV_HTML !== '0') { /* FAST_DEV_HTML_PATCHED */`;
    if (content.includes(targetSnippet)) {
      fs.writeFileSync(metroDevServerPath, content.replace(targetSnippet, replacementSnippet), 'utf8');
    }
  }
}
