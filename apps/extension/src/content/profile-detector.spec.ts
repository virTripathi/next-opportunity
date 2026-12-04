import { describe, it, expect } from 'vitest';
import { JSDOM } from 'jsdom';
import { detectProfilePage } from './profile-detector';
import { injectDraftIntoComposer } from './injector';

describe('ProfileDetector & Composer Injector', () => {
  it('extracts LinkedIn 2nd-degree profile with Connect button and company', () => {
    const dom = new JSDOM(`
      <main>
        <section class="pv-top-card">
          <h1>Manish Sharma</h1>
          <div class="text-body-medium break-words">Software Engineer at Stripe</div>
          <span class="dist-value">2nd</span>
          <button aria-label="Invite Manish Sharma to connect">Connect</button>
        </section>
      </main>
    `);

    const res = detectProfilePage(
      dom.window.document,
      'https://www.linkedin.com/in/manish-sharma/',
    );
    expect(res.isProfilePage).toBe(true);
    expect(res.profile?.platform).toBe('linkedin');
    expect(res.profile?.profileUrl).toBe('https://www.linkedin.com/in/manish-sharma');
    expect(res.profile?.fullName).toBe('Manish Sharma');
    expect(res.profile?.company).toBe('Stripe');
    expect(res.profile?.connectionDegree).toBe('2nd');
    expect(res.profile?.hasConnectButton).toBe(true);
  });

  it('detects 1st-degree LinkedIn connection when Message button is present without Connect', () => {
    const dom = new JSDOM(`
      <main>
        <section class="pv-top-card">
          <h1>Jane Doe</h1>
          <div class="text-body-medium break-words">Engineering Manager at Vercel</div>
          <span class="dist-value">1st</span>
          <button aria-label="Message Jane Doe">Message</button>
        </section>
      </main>
    `);

    const res = detectProfilePage(dom.window.document, 'https://www.linkedin.com/in/jane-doe');
    expect(res.isProfilePage).toBe(true);
    expect(res.profile?.connectionDegree).toBe('1st');
    expect(res.profile?.hasMessageButton).toBe(true);
    expect(res.profile?.hasConnectButton).toBe(false);
  });

  it('ignores non-profile X routes like /home and /search', () => {
    const dom = new JSDOM('<html><body></body></html>');
    expect(detectProfilePage(dom.window.document, 'https://x.com/home').isProfilePage).toBe(false);
    expect(
      detectProfilePage(dom.window.document, 'https://x.com/search?q=stripe').isProfilePage,
    ).toBe(false);
  });

  it('injects draft text into an open LinkedIn connect note textarea', () => {
    const dom = new JSDOM(`<textarea name="message" id="custom-message"></textarea>`);
    const result = injectDraftIntoComposer(
      dom.window.document,
      'Hi Manish, would love to connect!',
    );
    expect(result.injected).toBe(true);
    expect(result.location).toBe('linkedin_connect_note');
    expect((dom.window.document.querySelector('textarea') as HTMLTextAreaElement).value).toBe(
      'Hi Manish, would love to connect!',
    );
  });

  it('reports truthful error when no composer box is open', () => {
    const dom = new JSDOM(`<div>No input here</div>`);
    const result = injectDraftIntoComposer(dom.window.document, 'Hello');
    expect(result.injected).toBe(false);
    expect(result.error).toContain('No open Connect note');
  });
});
