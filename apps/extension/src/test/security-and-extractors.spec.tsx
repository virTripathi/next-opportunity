// @vitest-environment jsdom
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  DEFAULT_EXTENSION_KEY,
  getApiBaseUrl,
  getWebBaseUrl,
  normalizeApiUrl,
} from '../utils/config';
import { extractFromJsonLd } from '../content/extractors/jsonld.extractor';
import { extractFromHeuristics } from '../content/extractors/heuristic.extractor';
import { extractDomSnapshotFromDocument } from '../utils/dom-snapshot';
import { SidePanel } from '../sidepanel/SidePanel';
import { AutofillPanel } from '../sidepanel/AutofillPanel';
import { OutreachProfileCard } from '../sidepanel/OutreachProfileCard';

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

  it('resolves build-time API and Web URLs safely without runtime overrides', () => {
    expect(getApiBaseUrl()).toMatch(/^https?:\/\//);
    expect(getWebBaseUrl()).toMatch(/^https?:\/\//);
  });

  it('excludes <all_urls> and wildcard Render permissions from template manifest.json and pins deterministic key', () => {
    const manifest = JSON.parse(
      readFileSync(resolve(__dirname, '../../public/manifest.json'), 'utf8'),
    );
    expect(manifest.key).toBeTruthy();
    expect(manifest.host_permissions).not.toContain('<all_urls>');
    expect(manifest.host_permissions).not.toContain('https://*.onrender.com/*');
    expect(manifest.action?.default_popup).toBeUndefined();
    expect(manifest.side_panel?.default_path).toBe('sidepanel.html');
    expect(manifest.content_scripts[0].matches).not.toContain('<all_urls>');
    expect(manifest.content_scripts[0].matches).toEqual(
      expect.arrayContaining(['https://*/*', 'http://*/*']),
    );
    expect(manifest.content_scripts[0].all_frames).toBeFalsy();

    const pkg = JSON.parse(readFileSync(resolve(__dirname, '../../package.json'), 'utf8'));
    expect(pkg.version).toBe(manifest.version);
    expect(pkg.scripts.dev).toContain('vite.content.config.ts');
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

  it('closes an open login form when verification connects the web session', async () => {
    const onChanged = vi.fn();
    const get = vi.fn((_keys: unknown, callback: (data: object) => void) => callback({}));
    const sendMessage = vi.fn();
    (globalThis as any).chrome = {
      runtime: { sendMessage },
      tabs: {
        query: vi.fn(),
        onUpdated: { addListener: vi.fn(), removeListener: vi.fn() },
        onActivated: { addListener: vi.fn(), removeListener: vi.fn() },
      },
      storage: { local: { get }, onChanged: { addListener: onChanged, removeListener: vi.fn() } },
    };
    const container = document.createElement('div');
    const root = createRoot(container);
    await act(async () => root.render(React.createElement(SidePanel)));
    await act(async () =>
      container.querySelector<HTMLButtonElement>('button[title="Sign In"]')!.click(),
    );
    expect(container.querySelector('input[type="password"]')).toBeTruthy();
    const session = {
      accessToken: 'verified',
      userEmail: 'beta@example.com',
      userId: 'beta',
      connectedWebUrl: 'https://example.com',
    };
    get.mockImplementation((_keys, cb) => cb(session));
    sendMessage.mockClear();
    await act(async () => {
      onChanged.mock.calls.at(-1)![0](
        { connectedWebUrl: { newValue: session.connectedWebUrl } },
        'local',
      );
    });
    expect(container.querySelector('input[type="password"]')).toBeNull();
    expect(container.querySelector('button[title="Sign Out"]')).toBeTruthy();
    expect(sendMessage).toHaveBeenCalledWith(
      { type: 'GET_READINESS_STATUS' },
      expect.any(Function),
    );
    await act(async () => root.unmount());
  });

  it('sends LOGOUT to background service worker from SidePanel header Sign Out button', async () => {
    const sentMessages: any[] = [];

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
        sendMessage: vi.fn((msg: any, cb?: any) => {
          sentMessages.push(msg);
          if (cb) {
            cb(
              msg.type === 'GET_FEEDBACK_CONFIG'
                ? { success: true, data: { enabled: false } }
                : { success: true },
            );
          }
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
            };
            if (cb) cb(val);
            return Promise.resolve(val);
          }),
          remove: vi.fn(),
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

    const logoutBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.getAttribute('title') === 'Sign Out',
    );
    expect(logoutBtn).toBeDefined();

    await act(async () => {
      logoutBtn!.click();
    });

    expect(sentMessages).toEqual(expect.arrayContaining([{ type: 'LOGOUT' }]));
    expect(container.querySelector('button[title="Sign In"]')).not.toBeNull();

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

  it('redacts sensitive form inputs, textareas, and auth attributes from DOM snapshot while keeping job content', () => {
    document.body.innerHTML = `
      <main>
        <h1>Senior Infrastructure Engineer</h1>
        <form data-token="eyJhbGciOiJIUzI1NiJ9.secretpayload.sig">
          <input type="hidden" name="csrf" value="csrf-secret-xyz" />
          <input type="password" name="pwd" value="MySecretPass!" />
          <input type="email" name="email" value="private@example.com" />
          <textarea name="cover_letter">Private personal cover letter draft</textarea>
          <select name="visa">
            <option value="yes" selected>Yes</option>
          </select>
        </form>
      </main>
    `;

    const snapshot = extractDomSnapshotFromDocument();

    expect(snapshot.detectedHeadings).toContain('Senior Infrastructure Engineer');
    expect(snapshot.htmlSnippet).toContain('Senior Infrastructure Engineer');
    expect(snapshot.htmlSnippet).not.toContain('csrf-secret-xyz');
    expect(snapshot.htmlSnippet).not.toContain('MySecretPass!');
    expect(snapshot.htmlSnippet).not.toContain('private@example.com');
    expect(snapshot.htmlSnippet).not.toContain('Private personal cover letter draft');
    expect(snapshot.htmlSnippet).not.toContain('secretpayload');
    expect(snapshot.htmlSnippet).not.toContain('selected');
  });

  it('renders clean sign-in prompts in AutofillPanel and OutreachProfileCard when unauthenticated', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const onRequireSignIn = vi.fn();

    await act(async () => {
      root.render(
        React.createElement(AutofillPanel, {
          tabId: 1,
          user: null,
          autofillState: {
            gate: {
              isJobApplicationForm: true,
              isAuthWall: false,
              score: 90,
              atsPlatform: 'greenhouse',
              reasons: ['Verified ATS'],
            },
            proposals: [],
            lastReport: null,
            canUndo: false,
            authRequired: true,
          },
          scanning: false,
          error: 'Authentication required',
          onScanAutofill: vi.fn(),
          onRequireSignIn,
          onToast: vi.fn(),
        }),
      );
    });

    expect(container.textContent).toContain('Application Form Ready (greenhouse)');
    expect(container.textContent).toContain('Sign In to Autofill');
    expect(container.querySelector('.error-message')).toBeNull();

    await act(async () => {
      root.render(
        React.createElement(OutreachProfileCard, {
          tabId: 1,
          user: null,
          profileDetection: {
            isProfilePage: true,
            profile: {
              platform: 'linkedin',
              profileUrl: 'https://www.linkedin.com/in/janedoe',
              externalHandle: 'janedoe',
              fullName: 'Jane Doe',
              headline: 'Staff Engineer',
              company: 'Acme',
              connectionDegree: '2nd',
              hasConnectButton: true,
              hasMessageButton: false,
            },
          },
          resolved: null,
          outreachError: null,
          onSyncTabState: vi.fn(),
          onRequireSignIn,
          onShowToast: vi.fn(),
        }),
      );
    });

    expect(container.textContent).toContain('Jane Doe');
    expect(container.textContent).toContain('Sign In for Outreach');

    await act(async () => {
      root.unmount();
    });
  });

  it('automatically triggers START_INGEST_AND_RANK after login on a detected job without reopening auth modal', async () => {
    const sentMessages: any[] = [];
    const detectedJob = {
      sourceId: 'extension',
      sourceJobId: 'acme-1',
      company: 'Acme',
      title: 'Staff Engineer',
      canonicalUrl: 'https://acme.com/jobs/1',
    };
    const fakeTabState = {
      tabId: 7,
      url: 'https://acme.com/jobs/1',
      status: 'detected',
      detection: {
        isJobPage: true,
        confidence: 0.95,
        reasons: ['JSON-LD'],
        job: detectedJob,
      },
      saveResult: null,
      error: null,
      updatedAt: Date.now(),
    };

    (globalThis as any).chrome = {
      tabs: {
        query: vi.fn((_q: any, cb?: any) => {
          const tabs = [{ id: 7, url: 'https://acme.com/jobs/1', active: true }];
          if (cb) cb(tabs);
          return Promise.resolve(tabs);
        }),
        sendMessage: vi.fn((_tabId: number, _msg: any, cb?: any) => {
          if (cb) cb({ success: true, data: fakeTabState.detection });
        }),
        onActivated: { addListener: vi.fn(), removeListener: vi.fn() },
        onUpdated: { addListener: vi.fn(), removeListener: vi.fn() },
      },
      runtime: {
        sendMessage: vi.fn((msg: any, cb?: any) => {
          sentMessages.push(msg);
          if (cb) {
            if (msg.type === 'GET_TAB_STATE') {
              cb({ success: true, data: fakeTabState });
            } else if (msg.type === 'GET_FEEDBACK_CONFIG') {
              cb({ success: true, data: { enabled: false } });
            } else {
              cb({ success: true, data: {} });
            }
          }
        }),
        onMessage: { addListener: vi.fn(), removeListener: vi.fn() },
      },
      storage: {
        local: {
          setAccessLevel: vi.fn().mockResolvedValue(undefined),
          get: vi.fn((_k: any, cb?: any) => {
            if (cb) cb({});
            return Promise.resolve({});
          }),
          set: vi.fn(),
        },
        onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
      },
    };

    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        data: {
          accessToken: 'jwt-new',
          refreshToken: 'ref-new',
          user: { id: 'u-1', email: 'dev@example.com' },
        },
      }),
    } as Response);

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(React.createElement(SidePanel));
    });

    const signInHeaderBtn = container.querySelector('button[title="Sign In"]') as HTMLButtonElement;
    expect(signInHeaderBtn).toBeTruthy();

    await act(async () => {
      signInHeaderBtn.click();
    });

    const emailInput = container.querySelector('input[type="email"]') as HTMLInputElement;
    const passwordInput = container.querySelector('input[type="password"]') as HTMLInputElement;
    const form = container.querySelector('form') as HTMLFormElement;

    const nativeValueSetter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    )!.set!;

    await act(async () => {
      nativeValueSetter.call(emailInput, 'dev@example.com');
      emailInput.dispatchEvent(new Event('input', { bubbles: true }));
      nativeValueSetter.call(passwordInput, 'StrongPassword123!');
      passwordInput.dispatchEvent(new Event('input', { bubbles: true }));
    });

    const storageSetOrder: string[] = [];
    const origSet = (globalThis as any).chrome.storage.local.set;
    (globalThis as any).chrome.storage.local.set = vi.fn(async (items: any) => {
      await new Promise((r) => setTimeout(r, 20));
      storageSetOrder.push(`storage:${items.accessToken}`);
      if (origSet) origSet(items);
    });
    const origSendMessage = (globalThis as any).chrome.runtime.sendMessage;
    (globalThis as any).chrome.runtime.sendMessage = vi.fn((msg: any, cb?: any) => {
      storageSetOrder.push(`msg:${msg.type}`);
      return origSendMessage(msg, cb);
    });

    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });

    expect(sentMessages).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: 'RESET_ACCOUNT_SESSION', clearAllTabs: false }),
        expect.objectContaining({
          type: 'START_INGEST_AND_RANK',
          tabId: 7,
          forceRerank: false,
        }),
      ]),
    );
    expect(chrome.storage.local.setAccessLevel).toHaveBeenCalledWith({
      accessLevel: 'TRUSTED_CONTEXTS',
    });
    expect(storageSetOrder.indexOf('storage:jwt-new')).toBeGreaterThanOrEqual(0);
    expect(storageSetOrder.indexOf('storage:jwt-new')).toBeLessThan(
      storageSetOrder.indexOf('msg:START_INGEST_AND_RANK'),
    );
    expect(container.textContent).not.toContain('Sign In to runglane');

    await act(async () => {
      root.unmount();
    });
  });

  it('supports checkbox toggling & clearing, maxLength enforcement, AI maxLength forwarding, and preserves edits across fill in AutofillPanel', async () => {
    const sentMessages: Array<Record<string, any>> = [];
    let currentTabState = {
      gate: {
        isJobApplicationForm: true,
        isAuthWall: false,
        score: 95,
        atsPlatform: 'greenhouse' as const,
        reasons: ['Verified ATS'],
      },
      scannedAt: 1000,
      lastReport: null as any,
      canUndo: false,
      proposals: [
        {
          fieldKey: 'f0_relocate',
          frameId: 0,
          label: 'Open to relocation',
          controlKind: 'checkbox' as const,
          required: false,
          canonicalSlot: 'openToRelocation' as const,
          safetyCategory: 'standard' as const,
          proposedValue: 'Yes',
          proposedChecked: true,
          confidenceTier: 'HIGH' as const,
          sourceLabel: 'Relocation Preferences',
          suggestionOrigin: 'deterministic' as const,
          editable: true,
          selectedForFill: true,
        },
        {
          fieldKey: 'f0_nick',
          frameId: 0,
          label: 'Preferred Name',
          controlKind: 'text' as const,
          required: false,
          canonicalSlot: 'preferredName' as const,
          safetyCategory: 'standard' as const,
          proposedValue: 'Dev',
          confidenceTier: 'HIGH' as const,
          sourceLabel: 'Autofill Profile',
          suggestionOrigin: 'deterministic' as const,
          editable: true,
          selectedForFill: true,
          maxLength: 10,
        },
        {
          fieldKey: 'f0_cover',
          frameId: 0,
          label: 'Why Acme?',
          controlKind: 'textarea' as const,
          required: true,
          canonicalSlot: null,
          safetyCategory: 'standard' as const,
          proposedValue: '',
          confidenceTier: 'LOW' as const,
          sourceLabel: 'No saved profile data',
          editable: true,
          selectedForFill: false,
          maxLength: 20,
        },
      ],
    };

    (globalThis as any).chrome = {
      runtime: {
        lastError: null,
        sendMessage: vi.fn((msg: any, cb?: (res: any) => void) => {
          sentMessages.push(msg);
          if (msg.type === 'SUGGEST_TAB_AUTOFILL_AI') {
            cb?.({
              success: true,
              data: {
                provider: 'gemini',
                model: 'gemini-2.5-flash',
                suggestions: [
                  {
                    fieldKey: 'f0_cover',
                    status: 'answered',
                    value: '12345678901234567890-OVERFLOW',
                    confidence: 'MEDIUM',
                    reason: 'Matched CV',
                  },
                ],
              },
            });
            return;
          }
          if (msg.type === 'EXECUTE_TAB_AUTOFILL') {
            cb?.({
              success: true,
              data: {
                filled: [{ fieldKey: 'f0_nick', label: 'Preferred Name', status: 'filled' }],
                skipped: [],
                failed: [],
              },
            });
            return;
          }
          cb?.({ success: true });
        }),
      },
    };

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const onScanAutofill = vi.fn();

    await act(async () => {
      root.render(
        React.createElement(AutofillPanel, {
          tabId: 42,
          user: { id: 'u1', email: 'dev@example.com' },
          autofillState: currentTabState,
          scanning: false,
          error: null,
          onScanAutofill,
          onRequireSignIn: vi.fn(),
          onToast: vi.fn(),
        }),
      );
    });

    // Checkbox control rendered with checked=true; clearing it must drop proposedChecked & reduce Ready count
    const checkboxInput = container.querySelector('input[type="checkbox"]') as HTMLInputElement;
    expect(checkboxInput).not.toBeNull();
    expect(checkboxInput.checked).toBe(true);
    expect(container.textContent).toContain('2 Ready');

    const clearCheckboxBtn = container.querySelector(
      'button[title="Skip / clear checkbox"]',
    ) as HTMLButtonElement;
    expect(clearCheckboxBtn).not.toBeNull();
    await act(async () => {
      clearCheckboxBtn.click();
    });
    expect(container.textContent).toContain('1 Ready');

    // Re-toggling checkbox sets proposedChecked=true again ("2 Ready") then false ("Will uncheck")
    await act(async () => {
      checkboxInput.click();
    });
    expect(container.textContent).toContain('2 Ready');

    // Enforce maxLength on text input and textarea & clamp edits
    const textInput = container.querySelector('input[type="text"]') as HTMLInputElement;
    const textArea = container.querySelector('textarea') as HTMLTextAreaElement;
    expect(textInput.maxLength).toBe(10);
    expect(textArea.maxLength).toBe(20);

    const nativeInputSetter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    )!.set!;
    await act(async () => {
      nativeInputSetter.call(textInput, 'Alex-Toolong');
      textInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(textInput.value).toBe('Alex-Toolo');

    // Drafting with AI passes maxLength and clamps oversized returned suggestion
    const aiBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Draft Missing with AI'),
    )!;
    await act(async () => {
      aiBtn.click();
    });
    const aiMsg = sentMessages.find((m) => m.type === 'SUGGEST_TAB_AUTOFILL_AI');
    expect(aiMsg?.fields).toEqual([
      expect.objectContaining({ fieldKey: 'f0_cover', maxLength: 20 }),
    ]);
    expect(textArea.value).toBe('12345678901234567890');

    // Execute fill must NOT call onScanAutofill (wiping user edits) and must show Last Fill + Undo while keeping edits even if scannedAt updates
    const fillBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Fill Ready Fields'),
    )!;
    await act(async () => {
      fillBtn.click();
    });

    expect(onScanAutofill).not.toHaveBeenCalled();
    expect(container.textContent).toContain('Last Fill:');
    expect(container.textContent).toContain('Undo');
    expect((container.querySelector('input[type="text"]') as HTMLInputElement).value).toBe(
      'Alex-Toolo',
    );

    // Even if parent re-renders with incremented scannedAt, user/AI edits remain intact
    await act(async () => {
      root.render(
        React.createElement(AutofillPanel, {
          tabId: 42,
          user: { id: 'u1', email: 'dev@example.com' },
          autofillState: { ...currentTabState, scannedAt: 2000 },
          scanning: false,
          error: null,
          onScanAutofill,
          onRequireSignIn: vi.fn(),
          onToast: vi.fn(),
        }),
      );
    });
    expect((container.querySelector('input[type="text"]') as HTMLInputElement).value).toBe(
      'Alex-Toolo',
    );

    await act(async () => {
      root.unmount();
    });
  });

  it('retries SCAN_TAB_AUTOFILL once on transient MV3 message channel closure and succeeds', async () => {
    let scanAttempts = 0;
    const zohoState = {
      tabId: 12,
      url: 'https://xptsoftware.zohorecruit.in/jobs/Careers/26542000025120073/Senior-Full-Stack-Engineer-AI',
      status: 'detected',
      detection: {
        isJobPage: true,
        confidence: 60,
        reasons: ['URL'],
        job: {
          canonicalUrl:
            'https://xptsoftware.zohorecruit.in/jobs/Careers/26542000025120073/Senior-Full-Stack-Engineer-AI',
          title: 'Senior Full Stack Engineer (AI)',
          company: 'XPT Software Australia Pty Ltd',
          confidence: 60,
          extractor: 'heuristic',
        },
      },
      saveResult: null,
      error: null,
      updatedAt: Date.now(),
      autofill: {
        gate: {
          isJobApplicationForm: true,
          isAuthWall: false,
          score: 90,
          atsPlatform: 'zohorecruit',
          reasons: ['Verified ATS'],
        },
        proposals: [],
        lastReport: null,
        canUndo: false,
      },
    };

    const runtimeObj: any = {
      lastError: null,
      sendMessage: vi.fn((msg: any, cb?: any) => {
        if (msg.type === 'SCAN_TAB_AUTOFILL') {
          scanAttempts += 1;
          if (scanAttempts === 1) {
            runtimeObj.lastError = {
              message:
                'A listener indicated an asynchronous response by returning true, but the message channel closed before a response was received',
            };
            cb?.(undefined);
            runtimeObj.lastError = null;
            return;
          }
          runtimeObj.lastError = null;
          cb?.({ success: true, data: zohoState.autofill });
          return;
        }
        runtimeObj.lastError = null;
        if (msg.type === 'GET_TAB_STATE') {
          cb?.({ success: true, data: zohoState });
        } else if (msg.type === 'GET_FEEDBACK_CONFIG') {
          cb?.({ success: true, data: { enabled: false } });
        } else {
          cb?.({ success: true, data: {} });
        }
      }),
      onMessage: { addListener: vi.fn(), removeListener: vi.fn() },
    };

    (globalThis as any).chrome = {
      tabs: {
        query: vi.fn((_q: any, cb?: any) => {
          const tabs = [{ id: 12, url: zohoState.url, active: true }];
          cb?.(tabs);
          return Promise.resolve(tabs);
        }),
        sendMessage: vi.fn((_tabId: number, _msg: any, cb?: any) => {
          cb?.({ success: true, data: zohoState.detection });
        }),
        onActivated: { addListener: vi.fn(), removeListener: vi.fn() },
        onUpdated: { addListener: vi.fn(), removeListener: vi.fn() },
      },
      runtime: runtimeObj,
      storage: {
        local: {
          get: vi.fn((_k: any, cb?: any) => {
            cb?.({});
            return Promise.resolve({});
          }),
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

    await act(async () => {
      await new Promise((r) => setTimeout(r, 250));
    });

    expect(scanAttempts).toBe(2);
    expect(container.textContent).not.toContain('message channel closed');
    expect(container.textContent).toContain('Application Form Ready (zohorecruit)');

    await act(async () => {
      root.unmount();
    });
  });

  it('wires SearchableOptionInput ARIA combobox IDs, Escape modal dismissal, and BYOK remove confirmation', async () => {
    const { SearchableOptionInput } = await import('../sidepanel/SearchableOptionInput');
    const { SidePanelAuthModal } = await import('../sidepanel/SidePanelAuthModal');
    const { SidePanelByokModal } = await import('../sidepanel/SidePanelByokModal');

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        React.createElement(SearchableOptionInput, {
          value: '',
          options: [
            { label: 'India', value: 'IN' },
            { label: 'Netherlands', value: 'NL' },
          ],
          onChange: vi.fn(),
        }),
      );
    });

    const input = container.querySelector('input[role="combobox"]') as HTMLInputElement;
    await act(async () => {
      input.focus();
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    });
    const controlsId = input.getAttribute('aria-controls');
    expect(controlsId).toBeTruthy();
    expect(container.querySelector(`#${CSS.escape(controlsId!)}[role="listbox"]`)).toBeTruthy();
    expect(input.getAttribute('aria-activedescendant')).toBeTruthy();

    const onAuthCancel = vi.fn();
    await act(async () => {
      root.render(
        React.createElement(SidePanelAuthModal, {
          apiHostLabel: 'localhost:3000',
          loginError: null,
          loginEmail: '',
          setLoginEmail: vi.fn(),
          loginPassword: '',
          setLoginPassword: vi.fn(),
          isLoggingIn: false,
          safeWebBaseUrl: 'http://localhost:5173',
          onSubmit: vi.fn(),
          onCancel: onAuthCancel,
        }),
      );
    });
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(onAuthCancel).toHaveBeenCalledTimes(1);

    const sendMessage = vi.fn((msg: any, cb?: any) => {
      if (msg.type === 'BYOK_GET_STATUS') {
        cb?.({
          success: true,
          data: { hasVault: true, unlocked: true, provider: 'gemini', model: 'gemini-2.0-flash' },
        });
      } else {
        cb?.({
          success: true,
          data: { hasVault: false, unlocked: false },
        });
      }
    });
    (globalThis as any).chrome = {
      runtime: { sendMessage },
    };

    const onByokCancel = vi.fn();
    await act(async () => {
      root.render(
        React.createElement(SidePanelByokModal, {
          onUnlocked: vi.fn(),
          onCancel: onByokCancel,
        }),
      );
    });

    const removeBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Remove',
    )!;
    await act(async () => {
      removeBtn.click();
    });
    expect(sendMessage).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: 'BYOK_DELETE' }),
      expect.anything(),
    );

    const confirmBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Confirm'),
    )!;
    expect(confirmBtn).toBeTruthy();
    await act(async () => {
      confirmBtn.click();
    });
    expect(sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'BYOK_DELETE' }),
      expect.any(Function),
    );

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(onByokCancel).toHaveBeenCalledTimes(1);

    await act(async () => {
      root.unmount();
    });
  });

  it('renders 3-step extension Setup Checklist in idle state when signed out or missing profile', async () => {
    const { MissedJobFeedbackSection } = await import('../sidepanel/MissedJobFeedbackSection');
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    const onRequireSignIn = vi.fn();
    const onOpenByokModal = vi.fn();

    await act(async () => {
      root.render(
        React.createElement(MissedJobFeedbackSection, {
          user: null,
          readiness: null,
          byokStatus: { unlocked: false, hasVault: false },
          safeWebBaseUrl: 'http://localhost:5173',
          feedbackEnabled: false,
          showMissedJobNote: false,
          setShowMissedJobNote: vi.fn(),
          missedJobNote: '',
          setMissedJobNote: vi.fn(),
          includeDomForMissed: false,
          setIncludeDomForMissed: vi.fn(),
          isReportingMissed: false,
          onReportMissedJob: vi.fn(),
          onRequireSignIn,
          onOpenByokModal,
        }),
      );
    });

    expect(container.textContent).toContain('Setup Checklist');
    expect(container.textContent).toContain('1. Connect account');
    expect(container.textContent).toContain('2. Profile & resume');
    expect(container.textContent).toContain('3. AI key (optional)');

    const webLink = container.querySelector(
      'a[href="http://localhost:5173/?connect_extension=1"]',
    ) as HTMLAnchorElement;
    expect(webLink).toBeTruthy();

    await act(async () => {
      root.unmount();
    });
  });

  it('verifies key and saves device-bound BYOK from SidePanelByokModal with provider console link and recommended model', async () => {
    const { SidePanelByokModal } = await import('../sidepanel/SidePanelByokModal');
    const calls: any[] = [];
    (globalThis as any).chrome = {
      runtime: {
        sendMessage: vi.fn((msg: any, cb?: any) => {
          calls.push(msg);
          if (msg.type === 'BYOK_GET_STATUS') {
            cb?.({ success: true, data: { hasVault: false, unlocked: false } });
          } else if (msg.type === 'BYOK_VERIFY_KEY') {
            cb?.({
              success: true,
              data: { valid: true, provider: 'gemini', model: 'gemini-2.5-flash' },
            });
          } else if (msg.type === 'BYOK_SAVE_DEVICE_AND_UNLOCK') {
            cb?.({
              success: true,
              data: {
                hasVault: true,
                unlocked: true,
                mode: 'device',
                provider: 'gemini',
                model: 'gemini-2.5-flash',
              },
            });
          }
        }),
      },
    };

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const onUnlocked = vi.fn();

    await act(async () => {
      root.render(
        React.createElement(SidePanelByokModal, {
          onUnlocked,
          onCancel: vi.fn(),
        }),
      );
    });

    const consoleLink = container.querySelector(
      'a[href="https://aistudio.google.com/app/apikey"]',
    ) as HTMLAnchorElement;
    expect(consoleLink).toBeTruthy();
    expect(container.textContent).toContain('Gemini 3.5 Flash-Lite (Recommended)');

    const keyInput = container.querySelector('input[type="password"]') as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => {
      setter.call(keyInput, 'AIzaSidePanelValid123456');
      keyInput.dispatchEvent(new Event('input', { bubbles: true }));
    });

    const form = container.querySelector('form')!;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(calls.some((c) => c.type === 'BYOK_VERIFY_KEY')).toBe(true);
    expect(calls.some((c) => c.type === 'BYOK_SAVE_DEVICE_AND_UNLOCK')).toBe(true);
    expect(onUnlocked).toHaveBeenCalledTimes(1);

    await act(async () => {
      root.unmount();
    });
  });

  it('does not trigger a BYOK_GET_STATUS/GET_READINESS_STATUS loop when SidePanel opens SidePanelByokModal', async () => {
    let byokStatusCalls = 0;
    let readinessCalls = 0;

    (globalThis as any).chrome = {
      tabs: {
        query: vi.fn((_q: any, cb?: any) => {
          cb?.([]);
          return Promise.resolve([]);
        }),
        onActivated: { addListener: vi.fn(), removeListener: vi.fn() },
        onUpdated: { addListener: vi.fn(), removeListener: vi.fn() },
      },
      runtime: {
        lastError: null,
        sendMessage: vi.fn((msg: any, cb?: any) => {
          if (msg.type === 'BYOK_GET_STATUS') {
            byokStatusCalls += 1;
            cb?.({ success: true, data: { hasVault: false, unlocked: false } });
          } else if (msg.type === 'GET_READINESS_STATUS') {
            readinessCalls += 1;
            cb?.({
              success: true,
              data: {
                authenticated: true,
                user: { id: 'u1', email: 'u1@example.com' },
                readiness: null,
                byok: { hasVault: false, unlocked: false },
              },
            });
          } else {
            cb?.({ success: true, data: { enabled: false } });
          }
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
            };
            cb?.(val);
            return Promise.resolve(val);
          }),
          set: vi.fn(),
        },
        onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
      },
    };

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(React.createElement(SidePanel));
      });

      const keyBtn = container.querySelector(
        'button[aria-label="Browser AI Key"]',
      ) as HTMLButtonElement;
      expect(keyBtn).toBeTruthy();

      byokStatusCalls = 0;
      readinessCalls = 0;

      await act(async () => {
        keyBtn.click();
      });
      await act(async () => {
        await new Promise((r) => setTimeout(r, 80));
      });

      expect(byokStatusCalls).toBeLessThanOrEqual(2);
      expect(readinessCalls).toBeLessThanOrEqual(1);
    } finally {
      await act(async () => {
        root.unmount();
      });
    }
  });

  it('retries BYOK_VERIFY_KEY once when MV3 message channel closes transiently', async () => {
    const { SidePanelByokModal } = await import('../sidepanel/SidePanelByokModal');
    let verifyAttempts = 0;
    const runtimeObj: any = {
      lastError: null,
      sendMessage: vi.fn((msg: any, cb?: any) => {
        if (msg.type === 'BYOK_GET_STATUS') {
          runtimeObj.lastError = null;
          cb?.({ success: true, data: { hasVault: false, unlocked: false } });
        } else if (msg.type === 'BYOK_VERIFY_KEY') {
          verifyAttempts += 1;
          if (verifyAttempts === 1) {
            runtimeObj.lastError = {
              message:
                'A listener indicated an asynchronous response by returning true, but the message channel closed before a response was received',
            };
            cb?.(undefined);
            runtimeObj.lastError = null;
            return;
          }
          runtimeObj.lastError = null;
          cb?.({
            success: true,
            data: { valid: true, provider: 'gemini', model: 'gemini-2.5-flash' },
          });
        } else if (msg.type === 'BYOK_SAVE_DEVICE_AND_UNLOCK') {
          runtimeObj.lastError = null;
          cb?.({
            success: true,
            data: {
              hasVault: true,
              unlocked: true,
              mode: 'device',
              provider: 'gemini',
              model: 'gemini-2.5-flash',
            },
          });
        }
      }),
    };
    (globalThis as any).chrome = { runtime: runtimeObj };

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const onUnlocked = vi.fn();

    await act(async () => {
      root.render(React.createElement(SidePanelByokModal, { onUnlocked, onCancel: vi.fn() }));
    });

    const keyInput = container.querySelector('input[type="password"]') as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => {
      setter.call(keyInput, 'AIzaRetryValid123456');
      keyInput.dispatchEvent(new Event('input', { bubbles: true }));
    });

    const form = container.querySelector('form')!;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 250));
    });

    expect(verifyAttempts).toBe(2);
    expect(onUnlocked).toHaveBeenCalledTimes(1);

    await act(async () => {
      root.unmount();
    });
  });

  it('attaches runtime.lastError-safe callback to PROFILE_PAGE_UPDATED sendMessage', async () => {
    const sendCalls: Array<{ msg: any; cb: unknown }> = [];
    (globalThis as any).chrome = {
      runtime: {
        id: 'ext-1',
        lastError: null,
        sendMessage: vi.fn((msg: any, cb?: unknown) => {
          sendCalls.push({ msg, cb });
        }),
        onMessage: { addListener: vi.fn() },
      },
    };
    const originalLocation = window.location;
    Object.defineProperty(window, 'location', {
      value: { href: 'https://www.linkedin.com/in/ada-lovelace' },
      configurable: true,
    });
    document.body.innerHTML = '<main><h1>Ada Lovelace</h1></main>';

    try {
      const { notifyJobIfChanged } = await import('../content/index');
      notifyJobIfChanged();

      const profileCall = sendCalls.find((c) => c.msg?.type === 'PROFILE_PAGE_UPDATED');
      expect(profileCall).toBeDefined();
      expect(typeof profileCall?.cb).toBe('function');
    } finally {
      Object.defineProperty(window, 'location', {
        value: originalLocation,
        configurable: true,
      });
    }
  });
});
