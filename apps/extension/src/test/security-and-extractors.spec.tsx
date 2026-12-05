// @vitest-environment jsdom
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DEFAULT_EXTENSION_KEY, normalizeApiUrl } from '../utils/config';
import { extractFromJsonLd } from '../content/extractors/jsonld.extractor';
import { extractFromHeuristics } from '../content/extractors/heuristic.extractor';
import { extractDomSnapshotFromDocument } from '../utils/dom-snapshot';
import { SidePanel } from '../sidepanel/SidePanel';
import { Popup } from '../popup/Popup';

describe('Extension security, manifest hygiene & extractors', () => {
  beforeEach(() => {
    delete (globalThis as any).chrome;
    vi.restoreAllMocks();
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('does not embed a hardcoded development x-extension-key fallback', () => {
    expect(DEFAULT_EXTENSION_KEY).not.toContain('dev-extension-key-32chars-min-security!');
  });

  it('excludes <all_urls> from manifest.json host_permissions, pins deterministic key, and includes Render host permission', () => {
    const manifest = JSON.parse(
      readFileSync(resolve(__dirname, '../../public/manifest.json'), 'utf8'),
    );
    expect(manifest.key).toBeTruthy();
    expect(manifest.host_permissions).not.toContain('<all_urls>');
    expect(manifest.host_permissions).toContain('https://*.onrender.com/*');
    expect(manifest.content_scripts[0].matches).not.toContain('<all_urls>');
    expect(manifest.content_scripts[0].matches).toEqual(
      expect.arrayContaining(['https://*/*', 'http://*/*']),
    );
  });

  it('normalizes valid HTTP(S) API URLs and rejects invalid protocols', () => {
    expect(normalizeApiUrl('  https://api.example.com/// ')).toBe('https://api.example.com');
    expect(normalizeApiUrl('http://localhost:3000/')).toBe('http://localhost:3000');
    expect(normalizeApiUrl('javascript:alert(1)')).toBeNull();
    expect(normalizeApiUrl('not-a-url')).toBeNull();
  });

  it('does not inject mock Vercel job detection in SidePanel when chrome.tabs is unavailable', async () => {
    vi.useFakeTimers();
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(React.createElement(SidePanel));
    });
    await act(async () => {
      vi.advanceTimersByTime(500);
    });

    expect(container.textContent).not.toContain('Vercel');
    expect(container.textContent?.toLowerCase()).toContain('unavailable');

    await act(async () => {
      root.unmount();
    });
    vi.useRealTimers();
  });

  it('does not inject mock Vercel job detection in Popup when chrome.tabs is unavailable', async () => {
    vi.useFakeTimers();
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(React.createElement(Popup));
    });
    await act(async () => {
      vi.advanceTimersByTime(500);
    });

    expect(container.textContent).not.toContain('Vercel');
    expect(container.textContent?.toLowerCase()).toContain('unavailable');

    await act(async () => {
      root.unmount();
    });
    vi.useRealTimers();
  });

  it('calls POST /auth/logout before clearing SidePanel extension storage', async () => {
    const removedKeys: string[] = [];
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ success: true }),
    });
    vi.stubGlobal('fetch', fetchMock);

    (globalThis as any).chrome = {
      tabs: {
        query: vi.fn((_q: any, cb?: any) => {
          if (cb) cb([]);
          return Promise.resolve([]);
        }),
        onActivated: { addListener: vi.fn(), removeListener: vi.fn() },
        onUpdated: { addListener: vi.fn(), removeListener: vi.fn() },
      },
      runtime: {
        sendMessage: vi.fn((_m: any, cb?: any) => {
          if (cb) cb({ success: true, data: { enabled: false } });
        }),
        onMessage: { addListener: vi.fn(), removeListener: vi.fn() },
      },
      storage: {
        local: {
          get: vi.fn((_k: any, cb?: any) => {
            const val = {
              accessToken: 'jwt-1',
              refreshToken: 'ref-1',
              userId: 'u1',
              userEmail: 'u1@example.com',
              apiUrl: 'http://localhost:3000',
            };
            if (cb) cb(val);
            return Promise.resolve(val);
          }),
          remove: vi.fn((keys: string[]) => removedKeys.push(...keys)),
        },
        onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
      },
    };

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(React.createElement(SidePanel));
    });

    const settingsBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.getAttribute('title') === 'Settings',
    );
    expect(settingsBtn).toBeDefined();
    await act(async () => {
      settingsBtn!.click();
    });

    const logoutBtn = Array.from(container.querySelectorAll('button')).find(
      (b) =>
        b.getAttribute('title')?.toLowerCase().includes('sign out') ||
        b.getAttribute('title')?.toLowerCase().includes('logout') ||
        b.textContent?.toLowerCase().includes('sign out') ||
        b.textContent?.toLowerCase().includes('logout'),
    );
    expect(logoutBtn).toBeDefined();

    await act(async () => {
      logoutBtn!.click();
    });

    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:3000/auth/logout',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ refreshToken: 'ref-1' }),
      }),
    );
    expect(removedKeys).toContain('refreshToken');

    await act(async () => {
      root.unmount();
    });
  });

  it('extractFromJsonLd and extractFromHeuristics reject javascript: URLs', () => {
    const parser = new DOMParser();
    const doc = parser.parseFromString(
      `<!doctype html>
      <html>
        <head>
          <title>Staff Platform Engineer | Acme</title>
          <script type="application/ld+json">
            {
              "@type": "JobPosting",
              "title": "Staff Platform Engineer",
              "hiringOrganization": { "name": "Acme" },
              "url": "javascript:alert(1)",
              "directApply": true,
              "description": "<p>Build resilient distributed backend services in Go and TypeScript.</p>"
            }
          </script>
        </head>
        <body>
          <h1>Staff Platform Engineer</h1>
          <main><p>Build resilient distributed backend services in Go and TypeScript across cloud clusters.</p></main>
          <a href="javascript:alert(2)">Apply Now</a>
        </body>
      </html>`,
      'text/html',
    );

    const jsonLd = extractFromJsonLd(doc, 'https://acme.com/jobs/1');
    expect(jsonLd?.title).toBe('Staff Platform Engineer');
    expect(jsonLd?.canonicalUrl).toBe('https://acme.com/jobs/1');
    expect(jsonLd?.applyUrl).toBeNull();

    const heuristic = extractFromHeuristics(doc, 'https://acme.com/jobs/1');
    expect(heuristic?.applyUrl).toBeNull();

    const snapshot = extractDomSnapshotFromDocument();
    expect(snapshot.pageUrl).toBeTruthy();
    expect(Array.isArray(snapshot.detectedHeadings)).toBe(true);
  });
});
