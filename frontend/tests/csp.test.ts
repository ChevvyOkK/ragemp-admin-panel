// @vitest-environment node
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'vite';
import { afterAll, describe, expect, it } from 'vitest';
import { CONTENT_SECURITY_POLICY } from '../csp';

let outDir = '';

afterAll(async () => {
  if (outDir) await rm(outDir, { recursive: true, force: true });
});

describe('Content-Security-Policy of the production build', () => {
  it('is injected into index.html and the bundle needs no inline code or eval', async () => {
    outDir = await mkdtemp(join(tmpdir(), 'admin-csp-'));
    await build({ logLevel: 'silent', build: { outDir, emptyOutDir: true } });

    const html = await readFile(join(outDir, 'index.html'), 'utf8');
    expect(html).toContain('http-equiv="Content-Security-Policy"');
    // Vite writes attribute values HTML-escaped; browsers decode &#39; back to an apostrophe.
    expect(html.replaceAll('&#39;', "'")).toContain(CONTENT_SECURITY_POLICY);
    expect(CONTENT_SECURITY_POLICY).not.toMatch(/unsafe-(inline|eval)/);

    // What the policy forbids must not be present: inline scripts, inline <style>, remote origins.
    expect(html).not.toMatch(/<script(?![^>]*\ssrc=)[^>]*>/);
    expect(html).not.toMatch(/<style[\s>]/);
    expect(html).not.toMatch(/\s(?:src|href)="https?:\/\//);

    const assets = await readdir(join(outDir, 'assets'));
    const js = assets.filter((f) => f.endsWith('.js'));
    expect(js.length).toBeGreaterThan(0);
    for (const file of js) {
      const code = await readFile(join(outDir, 'assets', file), 'utf8');
      expect(code).not.toMatch(/\bnew Function\(|\beval\(/);
    }
  }, 60_000);
});
