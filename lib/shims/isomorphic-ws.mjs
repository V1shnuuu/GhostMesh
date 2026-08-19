/**
 * Browser shim for `isomorphic-ws`.
 *
 * `@midnight-ntwrk/midnight-js-indexer-public-data-provider` does
 * `import * as ws from 'isomorphic-ws'` and then reads `ws.WebSocket`. The
 * package's browser build only has a default export, so webpack resolves that
 * named import to `undefined` and fails the build. In a browser the platform
 * already provides `WebSocket`, so hand it over under both shapes.
 *
 * Aliased for the client bundle only — see `next.config.mjs`.
 */
const NativeWebSocket = globalThis.WebSocket;

export { NativeWebSocket as WebSocket };
export default NativeWebSocket;
