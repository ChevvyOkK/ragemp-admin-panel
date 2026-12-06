import type { Plugin } from 'vite';

// The production bundle is two static files (one script, one stylesheet) and talks only to /api on
// its own origin, so nothing needs 'unsafe-inline' or 'unsafe-eval'. data: covers inlined small assets.
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

/**
 * Adds the CSP as a <meta> tag to the built index.html only. The dev server needs inline scripts for HMR,
 * so it is left alone. frame-ancestors cannot be set from <meta>; the server that serves the build must
 * send it as a header (see README).
 */
export function cspPlugin(): Plugin {
  return {
    name: 'ragemp-admin-csp',
    apply: 'build',
    transformIndexHtml() {
      return [
        {
          tag: 'meta',
          attrs: { 'http-equiv': 'Content-Security-Policy', content: CONTENT_SECURITY_POLICY },
          injectTo: 'head-prepend',
        },
      ];
    },
  };
}
