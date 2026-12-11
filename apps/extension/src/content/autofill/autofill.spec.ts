import { describe, it, expect } from 'vitest';
import { JSDOM } from 'jsdom';
import { detectJobApplicationForm } from './form-gate';
import { scanDocumentFormFields } from './dom-scanner';
import { buildDeterministicProposals, classifyScannedFields } from './field-classifier';
import {
  executeAutofill,
  executeAutofillAsync,
  probeComboboxOptions,
  undoLastAutofill,
} from './framework-actuator';
import {
  filterSelectableOptions,
  resolveSelectedOption,
} from '../../sidepanel/SearchableOptionInput';
import { isProposalReady } from '../../sidepanel/AutofillPanel';
import { extractSubmittableAnswers, isSubmitActionButton } from './submit-capture';
import type {
  AutofillProfileBundle,
  AutofillSuggestionOrigin,
} from '@next-opportunity/shared-types';

const SAMPLE_BUNDLE: AutofillProfileBundle<string> = {
  email: 'virat@example.com',
  fullName: 'Virat Tripathi',
  headline: 'Senior Software Engineer',
  citizenship: 'India',
  openToRelocation: true,
  needsVisaSponsorship: false,
  targetCompensation: '2800000 INR',
  autofillProfile: {
    firstName: 'Virat',
    middleName: null,
    lastName: 'Tripathi',
    preferredName: 'Virat',
    mobilePhone: '+91 9876543210',
    homePhone: null,
    addressLine1: '42 MG Road',
    addressLine2: null,
    city: 'Bengaluru',
    stateProvince: 'Karnataka',
    postalCode: '560001',
    countryCode: 'IN',
    linkedinUrl: 'https://www.linkedin.com/in/virat',
    githubUrl: 'https://github.com/virat',
    portfolioUrl: 'https://virat.dev',
    noticePeriodDays: 30,
    earliestStartDate: '2026-12-15',
    salaryExpectationMin: 2500000,
    salaryExpectationMax: 2800000,
    salaryCurrency: 'INR',
    salaryPeriod: 'annual',
    workAuthByCountry: { IN: { authorized: true, requiresSponsorship: false } },
    eeoPreferences: { gender: 'Male', veteranStatus: null, disabilityStatus: null },
    preferredDocFormat: 'pdf',
  },
  educations: [],
  certifications: [],
  languages: [],
  experiences: [
    {
      title: 'Senior Software Engineer',
      company: 'Acme Cloud',
      isCurrent: true,
      skills: ['TypeScript', 'Python'],
    },
  ],
  primaryResume: { id: 'doc-1', fileName: 'Virat_CV.pdf', mimeType: 'application/pdf' },
};

describe('Zero-Token Job-Application Form Gate', () => {
  it('excludes e-commerce checkout forms under <all_urls> with zero score', () => {
    const dom = new JSDOM(
      `
      <form>
        <input type="text" autocomplete="cc-name" name="cardholder" />
        <input type="text" autocomplete="cc-number" name="cardNumber" />
        <input type="text" autocomplete="cc-csc" name="cvv" />
        <button type="submit">Pay Now</button>
      </form>
    `,
      { url: 'https://shop.example.com/checkout' },
    );

    const gate = detectJobApplicationForm(dom.window.document, dom.window.location.href);
    expect(gate.isJobApplicationForm).toBe(false);
    expect(gate.score).toBe(0);
  });

  it('excludes login/auth forms and marks ATS login walls without triggering autofill', () => {
    const genericLogin = new JSDOM(
      `
      <form>
        <input type="email" autocomplete="email" />
        <input type="password" autocomplete="current-password" />
        <button type="submit">Sign In</button>
      </form>
    `,
      { url: 'https://app.example.com/login' },
    );

    const genericGate = detectJobApplicationForm(
      genericLogin.window.document,
      genericLogin.window.location.href,
    );
    expect(genericGate.isJobApplicationForm).toBe(false);
    expect(genericGate.isAuthWall).toBe(false);

    const workdayLogin = new JSDOM(
      `
      <form data-automation-id="signInForm">
        <input type="email" data-automation-id="email" />
        <input type="password" data-automation-id="password" />
        <button type="submit">Sign In</button>
      </form>
    `,
      { url: 'https://cargill.wd5.myworkdayjobs.com/en-US/Cargill/login' },
    );

    const wdGate = detectJobApplicationForm(
      workdayLogin.window.document,
      workdayLogin.window.location.href,
    );
    expect(wdGate.isJobApplicationForm).toBe(false);
    expect(wdGate.isAuthWall).toBe(true);
    expect(wdGate.atsPlatform).toBe('workday');
  });

  it('excludes generic contact-us forms', () => {
    const dom = new JSDOM(
      `
      <form>
        <label>Your Name <input type="text" name="name" /></label>
        <label>Email <input type="email" name="email" /></label>
        <label>Message <textarea name="message"></textarea></label>
        <button type="submit">Send Message</button>
      </form>
    `,
      { url: 'https://agency.example.com/contact' },
    );

    const gate = detectJobApplicationForm(dom.window.document, dom.window.location.href);
    expect(gate.isJobApplicationForm).toBe(false);
  });

  it('detects Greenhouse, Lever, Ashby, and generic career forms with resume upload', () => {
    const greenhouse = new JSDOM(
      `
      <form id="application_form">
        <input name="job_application[first_name]" type="text" />
        <input name="job_application[last_name]" type="text" />
        <input type="file" name="resume" />
      </form>
    `,
      { url: 'https://boards.greenhouse.io/vercel/jobs/123' },
    );

    const ghGate = detectJobApplicationForm(
      greenhouse.window.document,
      greenhouse.window.location.href,
    );
    expect(ghGate.isJobApplicationForm).toBe(true);
    expect(ghGate.atsPlatform).toBe('greenhouse');

    const bespokeCareer = new JSDOM(
      `
      <form>
        <label for="cv">Resume / CV</label>
        <input id="cv" type="file" />
        <label>LinkedIn URL <input type="text" name="linkedin" /></label>
        <label>Are you authorized to work? <input type="text" name="work_auth" /></label>
        <button type="submit">Submit Application</button>
      </form>
    `,
      { url: 'https://acme.io/careers/apply' },
    );

    const bespokeGate = detectJobApplicationForm(
      bespokeCareer.window.document,
      bespokeCareer.window.location.href,
    );
    expect(bespokeGate.isJobApplicationForm).toBe(true);
    expect(bespokeGate.score).toBeGreaterThanOrEqual(60);
  });

  it('excludes LinkedIn navigation/search/footer language controls even with an active job breadcrumb and <main> job prose', () => {
    const linkedinPage = new JSDOM(
      `
      <!doctype html><html><body>
        <header>
          <input type="text" placeholder="Search" aria-label="Search" />
        </header>
        <main>
          <h1>Software Engineer</h1>
          <p>Requirements: work experience, computer science degree, LinkedIn profile.</p>
          <label for="assoc-search">Search associated members by keyword</label>
          <input id="assoc-search" type="text" placeholder="Search associated members by keyword" />
          <a role="button">Apply</a>
        </main>
        <footer>
          <label for="lang-select">Select language</label>
          <select id="lang-select"><option value="en">English</option></select>
        </footer>
      </body></html>
    `,
      { url: 'https://www.linkedin.com/jobs/view/123456/' },
    ).window.document;

    const gate = detectJobApplicationForm(
      linkedinPage,
      'https://www.linkedin.com/jobs/view/123456/',
      { hasJobBreadcrumb: true },
    );
    expect(gate.isJobApplicationForm).toBe(false);
    expect(gate.score).toBe(0);

    // Even under manual scan, navigation search bars and footer language selectors are excluded
    const scan = scanDocumentFormFields(linkedinPage, 0);
    expect(scan.fields).toHaveLength(0);
  });
});

describe('DOM Scanner, Classifier & Framework Actuator', () => {
  it('traverses open Shadow DOM, skips hidden honeypots, protects legal/EEO policies, fills and undoes', () => {
    const dom = new JSDOM(
      `
      <form id="app">
        <label for="fn">First Name</label>
        <input id="fn" type="text" autocomplete="given-name" required />

        <label for="ln">Last Name</label>
        <input id="ln" type="text" autocomplete="family-name" required />

        <label for="em">Email</label>
        <input id="em" type="email" />

        <input id="honeypot" type="text" name="first_name_trap" style="display:none" />

        <label for="country">Country</label>
        <select id="country">
          <option value="">Select</option>
          <option value="IN">India</option>
          <option value="US">United States</option>
        </select>

        <fieldset>
          <legend>Gender (Voluntary)</legend>
          <label><input type="radio" name="gender" value="Male" /> Male</label>
          <label><input type="radio" name="gender" value="Female" /> Female</label>
        </fieldset>

        <fieldset>
          <legend>Veteran Status (Voluntary)</legend>
          <label><input type="radio" name="veteran" value="Yes" /> Yes</label>
          <label><input type="radio" name="veteran" value="No" /> No</label>
        </fieldset>

        <label><input id="legal" type="checkbox" /> I certify and agree to the applicant acknowledgement declaration</label>
        <div id="shadow-host"></div>
      </form>
    `,
      { url: 'https://jobs.lever.co/acme/123' },
    );

    const doc = dom.window.document;
    const host = doc.getElementById('shadow-host')!;
    const shadow = host.attachShadow({ mode: 'open' });
    const shadowLabel = doc.createElement('label');
    shadowLabel.setAttribute('for', 'gh');
    shadowLabel.textContent = 'GitHub URL';
    const shadowInput = doc.createElement('input');
    shadowInput.id = 'gh';
    shadowInput.type = 'text';
    shadow.appendChild(shadowLabel);
    shadow.appendChild(shadowInput);

    const scan = scanDocumentFormFields(doc, 0);
    // Honeypot must be skipped
    expect(scan.fields.some((f) => f.id === 'honeypot')).toBe(false);
    // Shadow DOM field must be found
    expect(scan.fields.some((f) => f.id === 'gh')).toBe(true);

    const classified = classifyScannedFields(scan.fields);
    const proposals = buildDeterministicProposals(classified, SAMPLE_BUNDLE);

    const fnProposal = proposals.find((p) => p.canonicalSlot === 'firstName');
    expect(fnProposal?.proposedValue).toBe('Virat');
    expect(fnProposal?.confidenceTier).toBe('HIGH');

    const ghProposal = proposals.find((p) => p.canonicalSlot === 'githubUrl');
    expect(ghProposal?.proposedValue).toBe('https://github.com/virat');

    // Saved optional gender is HIGH; unset veteran status is LOW
    const genderProposal = proposals.find((p) => p.canonicalSlot === 'eeoGender');
    expect(genderProposal?.proposedValue).toBe('Male');
    expect(genderProposal?.confidenceTier).toBe('HIGH');

    const veteranProposal = proposals.find((p) => p.canonicalSlot === 'eeoVeteran');
    expect(veteranProposal?.confidenceTier).toBe('LOW');
    expect(veteranProposal?.selectedForFill).toBe(false);

    // Legal acknowledgement checkbox is strictly BLOCKED
    const legalProposal = proposals.find((p) => p.safetyCategory === 'legal_declaration');
    expect(legalProposal?.confidenceTier).toBe('BLOCKED');
    expect(legalProposal?.selectedForFill).toBe(false);

    // Execute autofill including an explicit attempt to toggle the legal checkbox (actuator must refuse!)
    const labelMap = new Map(classified.map((f) => [f.fieldKey, f.label]));
    const instructions = proposals
      .filter((p) => p.selectedForFill || p.safetyCategory === 'legal_declaration')
      .map((p) => ({
        fieldKey: p.fieldKey,
        frameId: p.frameId,
        controlKind: p.controlKind,
        safetyCategory: p.safetyCategory,
        value: p.proposedValue || 'true',
        checked: p.safetyCategory === 'legal_declaration' ? true : p.proposedChecked,
      }));

    const report = executeAutofill(instructions, scan.elementMap, labelMap);
    expect(report.filled.length).toBe(6); // fn, ln, em, country, gender, github
    expect(report.skipped.some((s) => s.fieldKey === legalProposal?.fieldKey)).toBe(true);
    expect((doc.getElementById('fn') as HTMLInputElement).value).toBe('Virat');
    expect((doc.getElementById('country') as HTMLSelectElement).value).toBe('IN');
    expect((doc.getElementById('legal') as HTMLInputElement).checked).toBe(false);
    expect(shadowInput.value).toBe('https://github.com/virat');

    // Undo restores original state
    const restored = undoLastAutofill();
    expect(restored).toBe(6);
    expect((doc.getElementById('fn') as HTMLInputElement).value).toBe('');
    expect((doc.getElementById('country') as HTMLSelectElement).value).toBe('');
  });

  it('detects, excludes honeypots/readOnly, and classifies BambooHR career application fields', () => {
    const doc = new JSDOM(
      `
      <!doctype html><html><body>
        <form id="job-application-form" novalidate>
          <div data-fabric-component="LayoutBox" aria-hidden="true">
            <label for="nickname_hpcsaf">Please leave this field blank</label>
            <input id="nickname_hpcsaf" name="nickname_hpcsaf" tabindex="-1" type="text" />
          </div>
          <div>
            <label for="firstName">First Name *</label>
            <input id="firstName" name="firstName" type="text" />
          </div>
          <div>
            <label for="lastName">Last Name *</label>
            <input id="lastName" name="lastName" type="text" />
          </div>
          <div>
            <label for="email">Email *</label>
            <input id="email" name="email" type="text" />
          </div>
          <div>
            <label for="phone">Phone *</label>
            <input id="phone" name="phone" type="text" />
          </div>
          <div>
            <label for="FabricTextField-83">Address *</label>
            <input id="FabricTextField-83" name="streetAddress.value" type="text" />
          </div>
          <div>
            <label for="FabricTextField-84">City *</label>
            <input id="FabricTextField-84" name="city.value" type="text" />
          </div>
          <div>
            <div><label for="fab-select85">County *</label></div>
            <div class="MuiBox-root">
              <div class="fab-Select" data-fabric-component="Select">
                <div class="fab-SelectToggle__container">
                  <button type="button" aria-haspopup="listbox" aria-label="County –Select–" class="fab-SelectToggle">–Select–</button>
                </div>
                <select aria-hidden="true" id="fab-select85" name="state.value" required tabindex="-1">
                  <option value="">Select</option>
                  <option value="KA">Karnataka</option>
                </select>
              </div>
            </div>
          </div>
          <div>
            <label for="FabricTextField-86">Post Code *</label>
            <input id="FabricTextField-86" name="zip.value" type="text" />
          </div>
          <div>
            <div><label for="fab-select87">Country *</label></div>
            <div class="fab-Select" data-fabric-component="Select">
              <div class="fab-SelectToggle__container">
                <button type="button" aria-haspopup="listbox" aria-label="Country United Kingdom" class="fab-SelectToggle">United Kingdom</button>
                <button type="button" aria-label="Clear Selection" class="fab-SelectToggle__clearButton"></button>
              </div>
              <select aria-hidden="true" id="fab-select87" name="countryId.value" required tabindex="-1">
                <option value="IN">India</option>
                <option value="UK">United Kingdom</option>
              </select>
            </div>
          </div>
          <div data-fabric-component="Flex">
            <p data-fabric-component="BodyText">Resume*</p>
            <div data-fabric-component="FileUpload">
              <div data-fabric-component="FileUploadInput">
                <button type="button">Choose File*</button>
                <input type="file" aria-label="file-input" tabindex="-1" />
              </div>
            </div>
          </div>
          <div>
            <label for="FabricTextField-88">Date Available *</label>
            <input id="FabricTextField-88" placeholder="dd/mm/yyyy" type="text" />
          </div>
          <div>
            <label for="desiredPay">Desired Pay</label>
            <input id="desiredPay" name="desiredPay" type="text" />
          </div>
          <div>
            <label for="websiteUrl">Website, Blog or Portfolio</label>
            <input id="websiteUrl" name="websiteUrl" type="text" />
          </div>
          <div>
            <label>Do you have the right to work in the United Kingdom without sponsorship?</label>
            <label><input type="radio" name="customQuestionAnswers.yes_no_180" value="Yes" />Yes</label>
            <label><input type="radio" name="customQuestionAnswers.yes_no_180" value="No" />No</label>
          </div>
          <textarea id="g-recaptcha-response" name="g-recaptcha-response" class="g-recaptcha-response"></textarea>
        </form>
        <div>
          <label for="FabricTextField-89">Link to This Job</label>
          <input id="FabricTextField-89" class="Mui-readOnly" readonly value="https://founderslaw.bamboohr.com/careers/95" />
          <button type="submit" form="job-application-form">Submit Application</button>
        </div>
      </body></html>
    `,
      { url: 'https://founderslaw.bamboohr.com/careers/95' },
    ).window.document;

    const gate = detectJobApplicationForm(doc, 'https://founderslaw.bamboohr.com/careers/95');
    expect(gate.isJobApplicationForm).toBe(true);
    expect(gate.atsPlatform).toBe('bamboohr');

    const { fields } = scanDocumentFormFields(doc, 0);
    const names = fields.map((f) => f.name || f.id);
    expect(names).not.toContain('nickname_hpcsaf');
    expect(names).not.toContain('FabricTextField-89');
    expect(names).not.toContain('g-recaptcha-response');

    const classified = classifyScannedFields(fields);
    const bySlot = new Map(
      classified.filter((f) => f.canonicalSlot).map((f) => [f.canonicalSlot!, f]),
    );
    expect(bySlot.get('firstName')?.label).toContain('First Name');
    expect(bySlot.get('lastName')?.label).toContain('Last Name');
    expect(bySlot.get('email')?.label).toContain('Email');
    expect(bySlot.get('mobilePhone')?.label).toContain('Phone');
    expect(bySlot.get('addressLine1')?.label).toContain('Address');
    expect(bySlot.get('city')?.label).toContain('City');
    expect(bySlot.get('stateProvince')?.label).toContain('County');
    expect(bySlot.get('postalCode')?.label).toContain('Post Code');
    expect(bySlot.get('country')?.label).toContain('Country');
    expect(bySlot.get('earliestStartDate')?.label).toContain('Date Available');
    expect(bySlot.get('salaryExpectation')?.label).toContain('Desired Pay');
    expect(bySlot.get('portfolioUrl')?.label).toContain('Website');
    expect(bySlot.get('workAuthorized')?.label).toContain('right to work');

    const proposals = buildDeterministicProposals(classified, SAMPLE_BUNDLE);
    const workAuthProposal = proposals.find((p) => p.canonicalSlot === 'workAuthorized');
    expect(workAuthProposal?.proposedValue).toBe('Yes');
  });

  it('rejects MyGreenhouse search listing when Apply modal is closed, and scopes cleanly to open Apply modal', () => {
    const searchOnlyDoc = new JSDOM(
      `
      <!doctype html><html><body>
        <input class="input" aria-label="Search for a job title" value="laravel" />
        <label id=":r4:-label" for=":r4:">Location</label>
        <input class="select__input" id="react-select-2-input" role="combobox" aria-labelledby=":r4:-label" />
        <button type="button">Search</button>
      </body></html>
    `,
      { url: 'https://my.greenhouse.io/jobs/search?query=laravel' },
    ).window.document;

    const searchGate = detectJobApplicationForm(
      searchOnlyDoc,
      'https://my.greenhouse.io/jobs/search?query=laravel',
    );
    expect(searchGate.isJobApplicationForm).toBe(false);
    expect(searchGate.atsPlatform).toBe('generic');

    const modalDoc = new JSDOM(
      `
      <!doctype html><html><body>
        <input class="input" aria-label="Search for a job title" placeholder="Search for a job title" value="laravel" />
        <label id=":r4:-label" for=":r4:">Location</label>
        <input class="select__input" id="react-select-2-input" role="combobox" aria-labelledby=":r4:-label" />

        <div role="dialog" id="radix-:r1a:" data-state="open">
          <form id="application-form" class="application--form">
            <label id="first_name-label" for="first_name">First Name*</label>
            <input id="first_name" aria-label="First Name" type="text" value="Virat" />

            <label id="last_name-label" for="last_name">Last Name*</label>
            <input id="last_name" aria-label="Last Name" type="text" value="Tripathi" />

            <label id="email-label" for="email">Email*</label>
            <input id="email" aria-label="Email" disabled type="text" value="virat@example.com" />

            <label id=":r1i:-label" for=":r1i:">Country</label>
            <input id="react-select-14-input" aria-labelledby=":r1i:-label" role="combobox" type="text" />

            <fieldset class="phone-input">
              <label id="phone-label" for="phone">Phone*</label>
              <button type="button" class="iti__selected-country" aria-label="Selected country" role="combobox">India +91</button>
              <div id="iti-3__dropdown-content" class="iti__dropdown-content iti__hide">
                <input type="text" class="iti__search-input" role="combobox" aria-label="Search" />
              </div>
              <input id="phone" name="phone" type="tel" />
            </fieldset>
          </form>
        </div>
      </body></html>
    `,
      { url: 'https://my.greenhouse.io/jobs/search?query=laravel' },
    ).window.document;

    const modalGate = detectJobApplicationForm(
      modalDoc,
      'https://my.greenhouse.io/jobs/search?query=laravel',
    );
    expect(modalGate.isJobApplicationForm).toBe(true);
    expect(modalGate.atsPlatform).toBe('greenhouse');

    const { fields, elementMap } = scanDocumentFormFields(modalDoc, 0);
    const labels = fields.map((f) => f.label);
    const ids = fields.map((f) => f.id);

    // Excludes background search bar, disabled email, intl-tel button, and hidden iti dropdown search
    expect(labels).not.toContain('Search for a job title');
    expect(ids).not.toContain('react-select-2-input');
    expect(ids).not.toContain('email');
    expect(labels).not.toContain('Selected country');
    expect(labels).not.toContain('Search');

    const classified = classifyScannedFields(fields);
    const labelMap = new Map(classified.map((f) => [f.fieldKey, f.label]));
    const proposals = buildDeterministicProposals(classified, SAMPLE_BUNDLE);
    const phoneProposal = proposals.find((p) => p.canonicalSlot === 'mobilePhone');
    expect(phoneProposal?.proposedValue).toBe('+91 9876543210');

    const phoneReport = executeAutofill(
      [
        {
          fieldKey: phoneProposal!.fieldKey,
          frameId: phoneProposal!.frameId,
          value: phoneProposal!.proposedValue!,
          controlKind: phoneProposal!.controlKind,
          safetyCategory: phoneProposal!.safetyCategory,
        },
      ],
      elementMap,
      labelMap,
    );
    expect(phoneReport.filled.length).toBe(1);
    expect((modalDoc.getElementById('phone') as HTMLInputElement).value).toBe('+91 9876543210');
  });

  it('probes lazy custom combobox options, filters searchable option lists, and actuates selection', async () => {
    const dom = new JSDOM(
      `
      <!doctype html><html><body>
        <form id="job-application-form">
          <div>
            <label for="fab-select85">County *</label>
            <div class="fab-Select" data-fabric-component="Select">
              <button
                type="button"
                id="county-toggle"
                data-menu-id="fab-menu59"
                aria-haspopup="listbox"
                aria-expanded="false"
                aria-label="County –Select–"
                class="fab-SelectToggle"
              >–Select–</button>
              <select aria-hidden="true" id="fab-select85" name="state.value" required tabindex="-1">
                <option value=""></option>
              </select>
            </div>
          </div>
          <div>
            <label id="country-lbl" for="react-select-14-input">Country</label>
            <input id="react-select-14-input" role="combobox" aria-labelledby="country-lbl" type="text" />
          </div>
        </form>
      </body></html>
    `,
      { url: 'https://founderslaw.bamboohr.com/careers/95' },
    );

    const doc = dom.window.document;
    const toggleBtn = doc.getElementById('county-toggle') as HTMLButtonElement;
    let selectedCounty = '';
    toggleBtn.addEventListener('click', () => {
      const existing = doc.getElementById('fab-menu59');
      if (existing) {
        existing.remove();
        toggleBtn.setAttribute('aria-expanded', 'false');
        return;
      }
      toggleBtn.setAttribute('aria-expanded', 'true');
      const menu = doc.createElement('ul');
      menu.id = 'fab-menu59';
      menu.setAttribute('role', 'listbox');
      for (const name of ['Greater London', 'Karnataka', 'Surrey']) {
        const li = doc.createElement('li');
        li.setAttribute('role', 'option');
        li.textContent = name;
        li.addEventListener('click', () => {
          selectedCounty = name;
          toggleBtn.textContent = name;
          menu.remove();
        });
        menu.appendChild(li);
      }
      doc.body.appendChild(menu);
    });

    const rsInput = doc.getElementById('react-select-14-input') as HTMLInputElement;
    let selectedCountry = '';
    rsInput.addEventListener('click', () => {
      if (doc.getElementById('react-select-14-listbox')) return;
      const listbox = doc.createElement('div');
      listbox.id = 'react-select-14-listbox';
      listbox.setAttribute('role', 'listbox');
      for (const label of ['India', 'United Kingdom', 'United States']) {
        const opt = doc.createElement('div');
        opt.setAttribute('role', 'option');
        opt.textContent = label;
        opt.addEventListener('click', () => {
          selectedCountry = label;
          listbox.remove();
        });
        listbox.appendChild(opt);
      }
      doc.body.appendChild(listbox);
    });

    // Probe lazy Fabric menu options cleanly and restore closed state
    const countyOptions = await probeComboboxOptions(toggleBtn);
    expect(countyOptions.map((o) => o.label)).toEqual(['Greater London', 'Karnataka', 'Surrey']);
    expect(doc.getElementById('fab-menu59')).toBeNull();

    // Searchable option list filtering & resolution
    expect(filterSelectableOptions(countyOptions, 'karn').map((o) => o.label)).toEqual([
      'Karnataka',
    ]);
    expect(resolveSelectedOption([{ value: 'IN', label: 'India' }], 'India')?.value).toBe('IN');

    // Scan and asynchronously actuate both custom combobox controls
    const scan = scanDocumentFormFields(doc, 0);
    const classified = classifyScannedFields(scan.fields);
    const proposals = buildDeterministicProposals(classified, SAMPLE_BUNDLE);
    const labelMap = new Map(classified.map((f) => [f.fieldKey, f.label]));

    const countyProposal = proposals.find((p) => p.canonicalSlot === 'stateProvince');
    const countryProposal = proposals.find((p) => p.canonicalSlot === 'country');
    expect(countyProposal?.controlKind).toBe('custom_combobox');
    expect(countryProposal?.controlKind).toBe('custom_combobox');

    const report = await executeAutofillAsync(
      [countyProposal!, countryProposal!].map((p) => ({
        fieldKey: p.fieldKey,
        frameId: p.frameId,
        controlKind: p.controlKind,
        safetyCategory: p.safetyCategory,
        value: p.proposedValue,
      })),
      scan.elementMap,
      labelMap,
    );

    expect(report.filled.length).toBe(2);
    expect(selectedCounty).toBe('Karnataka');
    expect(selectedCountry).toBe('India');
  });

  it('detects Zoho Recruit, resolves ancestor/Shadow-DOM labels without opaque IDs, disambiguates prefix dropdowns, and classifies fields', () => {
    const dom = new JSDOM(
      `
      <!doctype html><html><body>
        <form id="rec-form_web">
          <div class="crc-form-row">
            <span class="cw-field-title">First Name *</span>
            <div class="cw-multi-control">
              <select>
                <option value="-None-">-None-</option>
                <option value="Mr.">Mr.</option>
                <option value="Ms.">Ms.</option>
              </select>
              <input id="rec-form_172070000000003149" type="text" />
            </div>
            <div class="error">First Name cannot be empty</div>
          </div>

          <div class="crc-form-row">
            <span class="cw-field-title">Last Name *</span>
            <div class="cw-input-wrap">
              <input id="rec-form_172070000000003151" type="text" />
            </div>
          </div>

          <div class="crc-form-row">
            <span class="cw-field-title">Email *</span>
            <div class="cw-input-wrap">
              <input id="rec-form_172070000000003155" type="text" />
            </div>
          </div>

          <div class="crc-form-row">
            <span class="cw-field-title">Mobile *</span>
            <div class="cw-multi-control">
              <select>
                <option value="+91">India (+91)</option>
                <option value="+1">United States (+1)</option>
              </select>
              <input id="rec-form_172070000000003161" type="text" />
            </div>
          </div>

          <div class="crc-form-row">
            <span class="cw-field-title">Country *</span>
            <lyte-dropdown>
              <select>
                <option value="-None-">-None-</option>
                <option value="India">India</option>
              </select>
              <lyte-drop-box>
                <input id="inputId" type="text" />
              </lyte-drop-box>
            </lyte-dropdown>
          </div>

          <div class="crc-form-row">
            <span class="cw-field-title">Expected Salary (Per Month) *</span>
            <div class="cw-input-wrap">
              <input id="rec-form_172070000000003197" type="text" />
            </div>
          </div>

          <div class="crc-form-row">
            <span class="cw-field-title">Experience in Years *</span>
            <div class="cw-input-wrap">
              <input id="rec-form_172070000000003181" type="text" />
            </div>
          </div>

          <div class="crc-form-row">
            <span class="cw-field-title">Current Employer *</span>
            <div class="cw-input-wrap">
              <input id="rec-form_172070000000304001" type="text" />
            </div>
          </div>
        </form>
      </body></html>
    `,
      {
        url: 'https://airdonex.zohorecruit.in/jobs/Careers/172070000000628003/Full-Stack-Developer',
      },
    );

    const doc = dom.window.document;
    // Also verify Shadow DOM host label resolution
    const shadowHost = doc.createElement('crux-text-component');
    const row = doc.createElement('div');
    row.className = 'crc-form-row';
    const titleSpan = doc.createElement('span');
    titleSpan.textContent = 'LinkedIn *';
    row.appendChild(titleSpan);
    row.appendChild(shadowHost);
    const shadow = shadowHost.attachShadow({ mode: 'open' });
    const shadowInput = doc.createElement('input');
    shadowInput.type = 'text';
    shadowInput.id = 'rec-form_172070000000003227';
    shadow.appendChild(shadowInput);
    doc.querySelector('form')!.appendChild(row);

    const gate = detectJobApplicationForm(
      doc,
      'https://airdonex.zohorecruit.in/jobs/Careers/172070000000628003/Full-Stack-Developer',
    );
    expect(gate.isJobApplicationForm).toBe(true);
    expect(gate.atsPlatform).toBe('zohorecruit');

    const { fields } = scanDocumentFormFields(doc, 0);
    const labels = fields.map((f) => f.label);

    // Internal #inputId dropdown search must be excluded and no field may keep raw rec-form IDs
    expect(fields.some((f) => f.id === 'inputId')).toBe(false);
    expect(labels.some((l) => /rec form|input Id|^$/i.test(l))).toBe(false);
    expect(labels).toContain('Salutation');
    expect(labels).toContain('Phone Country Code');
    expect(labels).toContain('LinkedIn');

    const bundleWithExpDates = {
      ...SAMPLE_BUNDLE,
      experiences: [
        {
          type: 'job',
          title: 'Senior Software Engineer',
          company: 'Acme Cloud',
          startDate: '2022-01-01',
          endDate: '2026-01-01',
          isCurrent: false,
          skills: ['TypeScript'],
        },
      ],
    };
    const classified = classifyScannedFields(fields);
    const proposals = buildDeterministicProposals(classified, bundleWithExpDates);

    expect(proposals.find((p) => p.label === 'First Name')?.proposedValue).toBe('Virat');
    expect(proposals.find((p) => p.label === 'Salutation')?.canonicalSlot).toBeNull();
    expect(proposals.find((p) => p.label === 'Mobile')?.proposedValue).toBe('+91 9876543210');
    expect(proposals.find((p) => p.label === 'Phone Country Code')?.canonicalSlot).toBeNull();
    expect(proposals.find((p) => p.label === 'Country')?.proposedValue).toBe('India');
    expect(proposals.find((p) => p.label === 'Current Employer')?.proposedValue).toBe('Acme Cloud');
    expect(proposals.find((p) => p.label === 'LinkedIn')?.proposedValue).toBe(
      'https://www.linkedin.com/in/virat',
    );
    expect(proposals.find((p) => p.label === 'Experience in Years')?.proposedValue).toBe('4');
    // 2800000 annual / 12 = 233333 monthly
    expect(proposals.find((p) => p.label === 'Expected Salary (Per Month)')?.proposedValue).toBe(
      '233333',
    );
  });

  it('supports Manatal (careers-page.com) resume upload with multiple CVs, disambiguates sponsorship & salary blocks, and blocks terms checkbox', async () => {
    const dom = new JSDOM(
      `
      <!doctype html><html><body>
        <form class="job-application-form">
          <div class="field-row">
            <label for="full_name">What is your full name? *</label>
            <input id="full_name" type="text" placeholder="Your full name*" />
          </div>
          <div class="field-row attachment">
            <span>Resume *</span>
            <input id="resume_input" type="file" />
            <button type="button">Browse</button>
          </div>
          <div class="field-row">
            <label for="phone_num">What is your phone number? *</label>
            <input id="phone_num" type="tel" />
          </div>
          <div class="field-row">
            <label for="location_q">What is your current location? (city and country) *</label>
            <input id="location_q" type="text" placeholder="Select location" />
          </div>
          <div class="field-row">
            <label for="sponsor_q">Will you require sponsorship or authorization to legally work in the country where this role is based? *</label>
            <select id="sponsor_q">
              <option value="">-</option>
              <option value="No">No</option>
              <option value="Yes">Yes</option>
            </select>
          </div>
          <div class="field-row">
            <label for="notice_q">What is your notice period? *</label>
            <select id="notice_q">
              <option value="">-</option>
              <option value="Immediately">Immediately</option>
              <option value="30 days">30 days</option>
              <option value="60 days">60 days</option>
            </select>
          </div>
          <div class="question-block">
            <p>What is your current salary? (pick the most relevant currency)*</p>
            <div class="cols">
              <div><label for="cur_sal">Salary</label><input id="cur_sal" type="text" /></div>
              <div>
                <label for="cur_curr">Currency</label>
                <select id="cur_curr">
                  <option value="USD">USDUS Dollar</option>
                  <option value="INR">INRIndian Rupee</option>
                </select>
              </div>
              <div>
                <label for="cur_freq">Frequency</label>
                <select id="cur_freq">
                  <option value="Monthly">Monthly</option>
                  <option value="Annually">Annually</option>
                </select>
              </div>
            </div>
          </div>
          <div class="question-block">
            <p>What is your expected salary? (pick the most relevant currency)*</p>
            <div class="cols">
              <div><label for="exp_sal">Salary</label><input id="exp_sal" type="text" /></div>
            </div>
          </div>
          <div class="terms-row">
            <input id="terms_cb" type="checkbox" />
            <span>I agree to the <a href="/terms">terms and conditions</a> &amp; privacy policy</span>
          </div>
          <button type="submit">Apply now</button>
        </form>
      </body></html>
    `,
      { url: 'https://syfe.careers-page.com/jobs/e181d074-0e2b-4587-a480-476dfa6a7c71/apply' },
    );

    const doc = dom.window.document;
    const gate = detectJobApplicationForm(
      doc,
      'https://syfe.careers-page.com/jobs/e181d074-0e2b-4587-a480-476dfa6a7c71/apply',
    );
    expect(gate.isJobApplicationForm).toBe(true);
    expect(gate.atsPlatform).toBe('manatal');

    const bundleWithMultiCvs = {
      ...SAMPLE_BUNDLE,
      currentCompensation: '2200000 INR',
      targetLocations: ['Bengaluru, India'],
      primaryResume: { id: 'cv-1', fileName: 'Virat_FS.pdf', mimeType: 'application/pdf' },
      resumes: [
        {
          id: 'cv-1',
          title: 'Full Stack Resume',
          targetRole: 'Full Stack Developer',
          fileName: 'Virat_FS.pdf',
          mimeType: 'application/pdf',
          isPrimary: true,
        },
        {
          id: 'cv-2',
          title: 'Backend Resume',
          targetRole: 'Backend Engineer',
          fileName: 'Virat_BE.pdf',
          mimeType: 'application/pdf',
          isPrimary: false,
        },
      ],
    };

    const { fields, elementMap } = scanDocumentFormFields(doc, 0);
    const classified = classifyScannedFields(fields);
    const labelMap = new Map(classified.map((f) => [f.fieldKey, f.label]));
    const proposals = buildDeterministicProposals(classified, bundleWithMultiCvs);

    // Multi-CV resume field ready with both selectable options
    const resumeProposal = proposals.find((p) => p.canonicalSlot === 'resumeFile');
    expect(resumeProposal?.proposedValue).toBe('cv-1');
    expect(resumeProposal?.confidenceTier).toBe('HIGH');
    expect(resumeProposal?.options?.map((o) => o.value)).toEqual(['cv-1', 'cv-2']);

    // Location & sponsorship & notice period & salary blocks
    expect(proposals.find((p) => p.canonicalSlot === 'locationCombined')?.proposedValue).toBe(
      'Bengaluru, India',
    );
    expect(proposals.find((p) => p.canonicalSlot === 'needsVisaSponsorship')?.proposedValue).toBe(
      'No',
    );
    expect(proposals.find((p) => p.canonicalSlot === 'noticePeriodDays')?.proposedValue).toBe(
      '30 days',
    );
    expect(proposals.find((p) => p.canonicalSlot === 'currentSalary')?.proposedValue).toBe(
      '2200000',
    );
    expect(proposals.find((p) => p.canonicalSlot === 'salaryExpectation')?.proposedValue).toBe(
      '2800000',
    );
    expect(proposals.find((p) => p.canonicalSlot === 'salaryCurrency')?.proposedValue).toBe(
      'INRIndian Rupee',
    );
    expect(proposals.find((p) => p.canonicalSlot === 'salaryFrequency')?.proposedValue).toBe(
      'Annually',
    );

    // Terms & conditions checkbox blocked cleanly
    const termsProposal = proposals.find((p) => p.safetyCategory === 'legal_declaration');
    expect(termsProposal?.confidenceTier).toBe('BLOCKED');
    expect(termsProposal?.label).toContain('terms and conditions');

    // Verify binary resume file attachment via DataTransfer when user selects cv-2
    const resumeEl = doc.getElementById('resume_input') as HTMLInputElement;
    let storedFiles: FileList | null = resumeEl.files;
    Object.defineProperty(resumeEl, 'files', {
      configurable: true,
      get: () => storedFiles,
      set: (val: FileList) => {
        storedFiles = val;
      },
    });
    class JsdomDataTransfer {
      private list: File[] = [];
      items = {
        add: (file: File) => {
          this.list.push(file);
        },
      };
      get files(): FileList {
        return Object.assign([...this.list], {
          item: (index: number) => this.list[index] ?? null,
        }) as unknown as FileList;
      }
    }
    (dom.window as unknown as { DataTransfer: typeof DataTransfer }).DataTransfer =
      JsdomDataTransfer as unknown as typeof DataTransfer;

    const fileReport = await executeAutofillAsync(
      [
        {
          fieldKey: resumeProposal!.fieldKey,
          frameId: 0,
          controlKind: 'file',
          safetyCategory: 'standard',
          value: 'cv-2',
          documentId: 'cv-2',
          filePayload: {
            fileName: 'Virat_BE.pdf',
            mimeType: 'application/pdf',
            base64: Buffer.from('%PDF-1.4 mock-cv').toString('base64'),
          },
        },
      ],
      elementMap,
      labelMap,
    );
    expect(fileReport.filled.length).toBe(1);
    const attached = (doc.getElementById('resume_input') as HTMLInputElement).files;
    expect(attached?.length).toBe(1);
    expect(attached?.[0]?.name).toBe('Virat_BE.pdf');
  });

  it('reuses saved ApplicationAnswer entries deterministically and captures live AI/manual answers on submission', () => {
    const dom = new JSDOM(
      `
      <form id="app_form">
        <div>
          <label for="first_name">First Name</label>
          <input id="first_name" type="text" value="Virat" />
        </div>
        <div>
          <label for="ai_q">Please share an example of how you've leveraged AI in your day to day</label>
          <textarea id="ai_q"></textarea>
        </div>
        <div>
          <label for="why_q">Why are you excited about this role?</label>
          <textarea id="why_q">Building regulated fintech products.</textarea>
        </div>
        <div>
          <input id="terms" type="checkbox" checked />
          <label for="terms">I agree to the terms and conditions</label>
        </div>
        <button id="submit_btn" type="submit">Apply now</button>
      </form>
    `,
      { url: 'https://syfe.careers-page.com/jobs/123/apply' },
    );

    const doc = dom.window.document;
    const bundleWithAnswers: AutofillProfileBundle<string> = {
      ...SAMPLE_BUNDLE,
      savedAnswers: [
        {
          id: 'ans-1',
          userId: 'u1',
          normalizedQuestion:
            'please share an example of how you ve leveraged ai in your day to day',
          questionText: "Please share an example of how you've leveraged AI in your day to day",
          canonicalSlot: null,
          answerText: 'Automated code triage pipelines using structured LLM outputs.',
          usageCount: 2,
        },
      ],
    };

    const { fields, elementMap } = scanDocumentFormFields(doc, 0);
    const classified = classifyScannedFields(fields);
    const proposals = buildDeterministicProposals(classified, bundleWithAnswers);

    const aiQProposal = proposals.find((p) => p.label.includes('leveraged AI'));
    expect(aiQProposal?.proposedValue).toBe(
      'Automated code triage pipelines using structured LLM outputs.',
    );
    expect(aiQProposal?.confidenceTier).toBe('HIGH');
    expect(aiQProposal?.suggestionOrigin).toBe('saved_answer');
    expect(isProposalReady(aiQProposal!)).toBe(true);

    // Checkbox-less readiness check: blocked terms & empty custom questions are NOT ready
    const termsProposal = proposals.find((p) => p.safetyCategory === 'legal_declaration');
    const whyProposal = proposals.find((p) => p.label.includes('Why are you excited'));
    expect(isProposalReady(termsProposal!)).toBe(false);
    expect(isProposalReady(whyProposal!)).toBe(false);

    // Simulate user editing the AI answer on the page + receiving an AI draft for why_q before submit
    (doc.getElementById('ai_q') as HTMLTextAreaElement).value =
      'Built structured LLM triage bots cutting review time by 40%.';

    const fieldMetaMap = new Map(classified.map((f) => [f.fieldKey, f]));
    const originMap = new Map<string, AutofillSuggestionOrigin>([
      [aiQProposal!.fieldKey, 'ai_draft'],
      [whyProposal!.fieldKey, 'ai_draft'],
    ]);

    const submitBtn = doc.getElementById('submit_btn') as HTMLElement;
    expect(isSubmitActionButton(submitBtn)).toBe(true);

    const captured = extractSubmittableAnswers(elementMap, fieldMetaMap, originMap);
    expect(captured.map((c) => c.questionText)).toEqual([
      "Please share an example of how you've leveraged AI in your day to day",
      'Why are you excited about this role?',
    ]);
    // Must capture final live edited DOM value and exclude firstName & legal terms checkbox
    expect(captured[0].answerText).toBe(
      'Built structured LLM triage bots cutting review time by 40%.',
    );
    expect(captured[0].source).toBe('ai_draft');
  });

  it('detects custom React/Tailwind dropdown buttons (Role/Level) and transparent overlay selects while ignoring + Add action buttons', async () => {
    const dom = new JSDOM(
      `
      <form>
        <div class="grid">
          <div><label for="fn">* First name</label><input id="fn" type="text" /></div>
          <div><label for="ln">* Last name</label><input id="ln" type="text" /></div>
        </div>
        <div><label for="em">* Your Email</label><input id="em" type="email" /></div>
        <div class="grid">
          <div id="role_wrapper">
            <label>* Role</label>
            <button id="role_btn" type="button">
              <span>Product Manager</span>
              <svg viewBox="0 0 24 24"></svg>
            </button>
          </div>
          <div>
            <label for="lvl_btn">* Level</label>
            <button id="lvl_btn" type="button" aria-expanded="false">
              <span>Junior</span>
              <svg viewBox="0 0 24 24"></svg>
            </button>
          </div>
        </div>
        <div>
          <label>* Work Mode</label>
          <select id="wm_select" style="opacity: 0">
            <option value="remote">Remote</option>
            <option value="hybrid">Hybrid</option>
          </select>
        </div>
        <div>
          <label>* Skills</label>
          <button id="add_skills_btn" type="button">+ Add Skills</button>
        </div>
        <button id="continue_btn" type="button">Continue to Details</button>
      </form>
    `,
      { url: 'https://master.gtemas.com/contact' },
    );

    const doc = dom.window.document;
    const roleBtn = doc.getElementById('role_btn') as HTMLButtonElement;
    roleBtn.addEventListener('click', () => {
      if (!doc.getElementById('role_menu')) {
        const ul = doc.createElement('ul');
        ul.id = 'role_menu';
        ['Product Manager', 'Full Stack Developer', 'Software Engineer'].forEach((opt) => {
          const li = doc.createElement('li');
          li.textContent = opt;
          li.addEventListener('click', () => {
            roleBtn.querySelector('span')!.textContent = opt;
          });
          ul.appendChild(li);
        });
        doc.getElementById('role_wrapper')!.appendChild(ul);
      }
    });

    const { fields, elementMap } = scanDocumentFormFields(doc, 0);
    const labels = fields.map((f) => f.label);

    expect(labels).toContain('First name');
    expect(labels).toContain('Last name');
    expect(labels).toContain('Your Email');
    expect(labels).toContain('Role');
    expect(labels).toContain('Level');
    expect(labels).toContain('Work Mode');
    expect(labels.some((l) => l.includes('Add Skills') || l.includes('Continue'))).toBe(false);

    const roleField = fields.find((f) => f.label === 'Role')!;
    expect(roleField.controlKind).toBe('custom_combobox');
    expect(roleField.currentValue).toBe('Product Manager');

    const probedOptions = await probeComboboxOptions(elementMap.get(roleField.fieldKey)!);
    expect(probedOptions.map((o) => o.label)).toEqual([
      'Product Manager',
      'Full Stack Developer',
      'Software Engineer',
    ]);
  });

  it('scans Ant Design v5 Select comboboxes (type="search", readonly, opacity:0), extracts display value, probes portal options, and selects', async () => {
    const dom = new JSDOM(
      `
      <form id="gte-form-contact">
        <div class="ant-col ant-col-12">
          <div class="ant-form-item">
            <div class="ant-col ant-form-item-label">
              <label class="ant-form-item-required" title="First name">First name</label>
            </div>
            <div class="ant-col ant-form-item-control">
              <input placeholder="Your first name" id="gte-form-contact_firstName" type="text" value="">
            </div>
          </div>
        </div>
        <div class="ant-col ant-col-12">
          <div class="ant-form-item ant-form-item-has-success">
            <div class="ant-row ant-form-item-row">
              <div class="ant-col ant-form-item-label">
                <label for="gte-form-contact_role" class="ant-form-item-required" title="Role">Role</label>
              </div>
              <div class="ant-col ant-form-item-control">
                <div class="ant-form-item-control-input">
                  <div class="ant-form-item-control-input-content">
                    <div class="ant-select gte-select">
                      <div class="ant-select-selector">
                        <span class="ant-select-selection-search">
                          <input type="search" id="gte-form-contact_role" autocomplete="off" class="ant-select-selection-search-input" role="combobox" aria-expanded="false" aria-haspopup="listbox" aria-controls="gte-form-contact_role_list" aria-required="true" value="" readonly unselectable="on" style="opacity: 0;">
                        </span>
                        <span class="ant-select-selection-item" title="Product Manager">Product Manager</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </form>
    `,
      { url: 'https://master.gtemas.com/contact' },
    );

    const doc = dom.window.document;
    const selector = doc.querySelector('.ant-select-selector') as HTMLElement;
    const selectionDisplay = doc.querySelector('.ant-select-selection-item') as HTMLElement;
    let selectedRole = 'Product Manager';
    selector.addEventListener('click', () => {
      if (doc.querySelector('.ant-select-dropdown')) return;
      const portal = doc.createElement('div');
      portal.className = 'ant-select-dropdown';
      const listbox = doc.createElement('div');
      listbox.id = 'gte-form-contact_role_list';
      listbox.setAttribute('role', 'listbox');
      listbox.style.height = '0';
      portal.appendChild(listbox);
      const list = doc.createElement('div');
      list.className = 'rc-virtual-list-holder-inner';
      for (const opt of ['Product Manager', 'Full Stack Developer', 'Software Engineer']) {
        const item = doc.createElement('div');
        item.className = 'ant-select-item ant-select-item-option';
        const content = doc.createElement('div');
        content.className = 'ant-select-item-option-content';
        content.textContent = opt;
        item.appendChild(content);
        item.addEventListener('click', () => {
          selectedRole = opt;
          selectionDisplay.textContent = opt;
          portal.remove();
        });
        list.appendChild(item);
      }
      portal.appendChild(list);
      doc.body.appendChild(portal);
    });

    const { fields, elementMap } = scanDocumentFormFields(doc, 0);
    const roleField = fields.find((f) => f.label === 'Role');
    expect(roleField).toBeDefined();
    expect(roleField?.controlKind).toBe('custom_combobox');
    expect(roleField?.currentValue).toBe('Product Manager');

    const roleEl = elementMap.get(roleField!.fieldKey)!;
    const options = await probeComboboxOptions(roleEl);
    expect(options.map((o) => o.label)).toEqual([
      'Product Manager',
      'Full Stack Developer',
      'Software Engineer',
    ]);

    const report = await executeAutofillAsync(
      [
        {
          fieldKey: roleField!.fieldKey,
          frameId: 0,
          controlKind: 'custom_combobox',
          safetyCategory: 'standard',
          value: 'Full Stack Developer',
        },
      ],
      elementMap,
      new Map([[roleField!.fieldKey, 'Role']]),
    );
    expect(report.filled.length).toBe(1);
    expect(selectedRole).toBe('Full Stack Developer');
  });

  it('does not trigger Workday gate (+90) from generic data-automation-id attributes alone', () => {
    const genericDom = new JSDOM(
      `
      <form>
        <div data-automation-id="newsletter-box">
          <input type="text" name="subscriber" />
          <input type="email" name="newsletterEmail" />
        </div>
      </form>
      `,
      { url: 'https://random-blog.example.com/widget' },
    );

    const gate = detectJobApplicationForm(
      genericDom.window.document,
      genericDom.window.location.href,
    );
    expect(gate.atsPlatform).toBe('generic');
    expect(gate.isJobApplicationForm).toBe(false);
    expect(gate.score).toBeLessThan(60);
  });

  it('excludes password inputs even on >5-field forms and blocks PIN, passcode, IBAN, and OTP fields', () => {
    const dom = new JSDOM(
      `
      <form id="application_form">
        <label>First Name <input type="text" name="firstName" /></label>
        <label>Last Name <input type="text" name="lastName" /></label>
        <label>Email <input type="email" name="email" /></label>
        <label>Account Password <input type="password" name="acctPwd" /></label>
        <label>Security PIN <input type="text" name="pinCode" /></label>
        <label>One-Time Passcode (OTP) <input type="text" name="otp" /></label>
        <label>Bank IBAN <input type="text" name="iban" /></label>
      </form>
      `,
      { url: 'https://boards.greenhouse.io/acme/jobs/1' },
    );

    const { fields } = scanDocumentFormFields(dom.window.document, 0);
    expect(fields.some((f) => f.inputType === 'password' || f.name === 'acctPwd')).toBe(false);

    const pinField = fields.find((f) => f.name === 'pinCode');
    const otpField = fields.find((f) => f.name === 'otp');
    const ibanField = fields.find((f) => f.name === 'iban');
    expect(pinField?.safetyCategory).toBe('sensitive_blocked');
    expect(otpField?.safetyCategory).toBe('sensitive_blocked');
    expect(ibanField?.safetyCategory).toBe('sensitive_blocked');
  });

  it('uses token boundaries when matching select and custom_combobox options instead of unanchored substrings', async () => {
    const dom = new JSDOM(
      `
      <form id="application_form">
        <label for="gender">Gender</label>
        <select id="gender" name="gender">
          <option value="">Select</option>
          <option value="f">Female</option>
          <option value="m">Male</option>
        </select>
        <label for="country">Country</label>
        <select id="country" name="country">
          <option value="">Select</option>
          <option value="id">Indonesia</option>
        </select>
        <div id="gender_combo_wrap">
          <label for="gender_btn">Gender Choice</label>
          <button id="gender_btn" type="button" role="combobox" aria-expanded="false" aria-controls="gender_listbox"><span>Select</span></button>
          <ul id="gender_listbox" role="listbox">
            <li role="option" data-value="Female">Female</li>
            <li role="option" data-value="Male">Male</li>
          </ul>
        </div>
      </form>
      `,
      { url: 'https://boards.greenhouse.io/acme/jobs/1' },
    );

    const doc = dom.window.document;
    const genderSelect = doc.getElementById('gender') as HTMLSelectElement;
    const countrySelect = doc.getElementById('country') as HTMLSelectElement;
    const genderBtn = doc.getElementById('gender_btn') as HTMLButtonElement;
    const liEls = Array.from(doc.querySelectorAll('#gender_combo_wrap li')) as HTMLLIElement[];
    for (const li of liEls) {
      li.addEventListener('click', () => {
        genderBtn.querySelector('span')!.textContent = li.textContent || '';
      });
    }

    const elemMap = new Map<string, HTMLElement>([
      ['g1', genderSelect],
      ['c1', countrySelect],
      ['gc1', genderBtn],
    ]);
    const labels = new Map([
      ['g1', 'Gender'],
      ['c1', 'Country'],
      ['gc1', 'Gender Choice'],
    ]);

    const report = await executeAutofillAsync(
      [
        {
          fieldKey: 'g1',
          frameId: 0,
          controlKind: 'select',
          safetyCategory: 'eeo_demographic',
          value: 'Male',
        },
        {
          fieldKey: 'c1',
          frameId: 0,
          controlKind: 'select',
          safetyCategory: 'standard',
          value: 'IN',
        },
        {
          fieldKey: 'gc1',
          frameId: 0,
          controlKind: 'custom_combobox',
          safetyCategory: 'eeo_demographic',
          value: 'Male',
        },
      ],
      elemMap,
      labels,
    );

    expect(genderSelect.value).toBe('m');
    expect(countrySelect.value).toBe('');
    expect(report.skipped.some((s) => s.fieldKey === 'c1')).toBe(true);
    expect(genderBtn.querySelector('span')?.textContent).toBe('Male');
  });

  it('safely handles base64url / data-URI resume payloads and rejects corrupt base64 without throwing', () => {
    const dom = new JSDOM(
      `
      <form id="application_form">
        <input id="cv_ok" type="file" />
        <input id="cv_bad" type="file" />
      </form>
      `,
      { url: 'https://boards.greenhouse.io/acme/jobs/1' },
    );
    const doc = dom.window.document;
    const cvOk = doc.getElementById('cv_ok') as HTMLInputElement;
    const cvBad = doc.getElementById('cv_bad') as HTMLInputElement;
    let storedFiles: FileList | null = cvOk.files;
    Object.defineProperty(cvOk, 'files', {
      configurable: true,
      get: () => storedFiles,
      set: (val: FileList) => {
        storedFiles = val;
      },
    });
    class MockDataTransfer {
      private list: File[] = [];
      items = {
        add: (f: File) => this.list.push(f),
      };
      get files(): FileList {
        return Object.assign([...this.list], {
          item: (idx: number) => this.list[idx] ?? null,
        }) as unknown as FileList;
      }
    }
    (dom.window as unknown as { DataTransfer: typeof DataTransfer }).DataTransfer =
      MockDataTransfer as unknown as typeof DataTransfer;

    const elemMap = new Map<string, HTMLElement>([
      ['ok', cvOk],
      ['bad', cvBad],
    ]);
    const labels = new Map([
      ['ok', 'Resume'],
      ['bad', 'Bad Resume'],
    ]);

    const pdfBytes = Buffer.from('%PDF-1.4\nhello?>', 'utf8');
    const base64Url = pdfBytes
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');

    const report = executeAutofill(
      [
        {
          fieldKey: 'ok',
          frameId: 0,
          controlKind: 'file',
          safetyCategory: 'standard',
          value: 'res-1',
          filePayload: {
            fileName: 'cv.pdf',
            mimeType: 'application/pdf',
            base64: `data:application/pdf;base64, ${base64Url}`,
          },
        },
        {
          fieldKey: 'bad',
          frameId: 0,
          controlKind: 'file',
          safetyCategory: 'standard',
          value: 'res-2',
          filePayload: {
            fileName: 'broken.pdf',
            mimeType: 'application/pdf',
            base64: '!!!not-valid-base64!!!',
          },
        },
      ],
      elemMap,
      labels,
    );

    expect(report.filled.map((f) => f.fieldKey)).toEqual(['ok']);
    expect(report.failed).toEqual([
      expect.objectContaining({
        fieldKey: 'bad',
        status: 'failed',
        reason: expect.stringMatching(/invalid resume file payload/i),
      }),
    ]);
  });

  it('sets React _valueTracker to previous non-empty value on undo and restores custom_combobox selections', async () => {
    const dom = new JSDOM(
      `
      <form id="application_form">
        <label for="first_name">First Name</label>
        <input id="first_name" type="text" value="" />
        <div id="role_wrapper">
          <label for="role_btn">Role</label>
          <button id="role_btn" type="button" role="combobox" aria-expanded="false"><span>Product Manager</span></button>
        </div>
      </form>
      `,
      { url: 'https://master.gtemas.com/contact' },
    );

    const doc = dom.window.document;
    const firstInput = doc.getElementById('first_name') as HTMLInputElement;
    const trackerCalls: string[] = [];
    (
      firstInput as unknown as {
        _valueTracker?: { getValue: () => string; setValue: (v: string) => void };
      }
    )._valueTracker = {
      getValue: () => trackerCalls[trackerCalls.length - 1] ?? '',
      setValue: (v: string) => {
        trackerCalls.push(v);
      },
    };

    const roleBtn = doc.getElementById('role_btn') as HTMLButtonElement;
    roleBtn.addEventListener('click', () => {
      if (!doc.getElementById('role_menu')) {
        const ul = doc.createElement('ul');
        ul.id = 'role_menu';
        ['Product Manager', 'Software Engineer'].forEach((opt) => {
          const li = doc.createElement('li');
          li.textContent = opt;
          li.addEventListener('click', () => {
            roleBtn.querySelector('span')!.textContent = opt;
          });
          ul.appendChild(li);
        });
        doc.getElementById('role_wrapper')!.appendChild(ul);
      }
    });

    const elemMap = new Map<string, HTMLElement>([
      ['fn', firstInput],
      ['role', roleBtn],
    ]);
    const labels = new Map([
      ['fn', 'First Name'],
      ['role', 'Role'],
    ]);

    await executeAutofillAsync(
      [
        {
          fieldKey: 'fn',
          frameId: 0,
          controlKind: 'text',
          safetyCategory: 'standard',
          value: 'Ada',
        },
        {
          fieldKey: 'role',
          frameId: 0,
          controlKind: 'custom_combobox',
          safetyCategory: 'standard',
          value: 'Software Engineer',
        },
      ],
      elemMap,
      labels,
    );

    expect(firstInput.value).toBe('Ada');
    expect(roleBtn.querySelector('span')?.textContent).toBe('Software Engineer');

    const restored = undoLastAutofill();
    expect(restored).toBe(2);
    expect(firstInput.value).toBe('');
    // React's _valueTracker must be primed with the old value ('Ada'), not '', so React sees a change to ''
    expect(trackerCalls[trackerCalls.length - 1]).toBe('Ada');
    expect(roleBtn.querySelector('span')?.textContent).toBe('Product Manager');
  });

  it('uses separator-only rules in classifier, extracts numeric salary on number inputs, and propagates maxLength', () => {
    const dom = new JSDOM(
      `
      <form id="application_form">
        <label for="weird">Pin Verification Code</label>
        <input id="weird" name="pin0code" type="text" maxlength="8" />
        <label for="hotel">Hotel Name</label>
        <input id="hotel" name="hotelName" type="text" />
        <label for="exp_num">Expected Salary</label>
        <input id="exp_num" name="expected_salary" type="number" />
        <label for="cur">Currency</label>
        <select id="cur" name="currency">
          <option value="fraud">Fraud Check Currency</option>
          <option value="INR">Indian Rupee (INR)</option>
        </select>
        <label for="about">About</label>
        <textarea id="about" name="about_me" maxlength="120"></textarea>
      </form>
      `,
      { url: 'https://boards.greenhouse.io/acme/jobs/1' },
    );

    const { fields } = scanDocumentFormFields(dom.window.document, 0);
    const classified = classifyScannedFields(fields);

    const weirdField = classified.find((f) => f.name === 'pin0code');
    const hotelField = classified.find((f) => f.name === 'hotelName');
    expect(weirdField?.canonicalSlot).toBeNull();
    expect(hotelField?.canonicalSlot).toBeNull();

    const bundleNoRange: AutofillProfileBundle<string> = {
      ...SAMPLE_BUNDLE,
      autofillProfile: {
        ...SAMPLE_BUNDLE.autofillProfile,
        salaryExpectationMin: null,
        salaryExpectationMax: null,
        salaryCurrency: 'INR',
      },
      targetCompensation: '2800000 INR',
    };

    const proposals = buildDeterministicProposals(classified, bundleNoRange);
    const expProposal = proposals.find((p) => p.label === 'Expected Salary');
    const curProposal = proposals.find((p) => p.label === 'Currency');
    const aboutProposal = proposals.find((p) => p.label === 'About');

    expect(expProposal?.proposedValue).toBe('2800000');
    expect(curProposal?.proposedValue).toBe('Indian Rupee (INR)');
    expect(aboutProposal?.maxLength).toBe(120);
  });
});
