import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dirname = path.dirname(fileURLToPath(import.meta.url));

/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
    remotePatterns: [],
  },

  webpack: (config, { isServer }) => {
    // @midnight-ntwrk/ledger and onchain-runtime ship as wasm-bindgen modules.
    config.experiments = { ...config.experiments, asyncWebAssembly: true, layers: true };

    // asyncWebAssembly emits top-level await in the wasm glue. Webpack infers
    // support from the browserslist targets and warns when it cannot; state it
    // explicitly — every target in package.json's browserslist supports it.
    config.output = {
      ...config.output,
      environment: { ...config.output?.environment, asyncFunction: true },
    };

    if (!isServer) {
      config.resolve.alias = {
        ...config.resolve.alias,
        // See lib/shims/isomorphic-ws.mjs — the upstream browser build has no
        // named `WebSocket` export, which the indexer provider relies on.
        'isomorphic-ws': path.resolve(dirname, 'lib/shims/isomorphic-ws.mjs'),
      };

      // Node built-ins reached only by the Midnight packages' server code paths.
      // lib/midnight loads the SDK dynamically, in the browser, so those paths
      // are never taken here.
      config.resolve.fallback = {
        ...config.resolve.fallback,
        fs: false,
        path: false,
        crypto: false,
      };
    }

    return config;
  },
};

export default nextConfig;
