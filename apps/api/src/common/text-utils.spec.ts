import { extractSalaryFromText, inferSeniority, inferWorkMode, stripHtml } from './text-utils';

describe('text-utils', () => {
  describe('stripHtml', () => {
    it('strips HTML tags cleanly for single-paragraph feeds', () => {
      expect(
        stripHtml('<p>Join our team building scalable APIs in <strong>TypeScript</strong>.</p>'),
      ).toBe('Join our team building scalable APIs in TypeScript.');
    });

    it('handles double-encoded entities, Office spans, Outlook safelinks, and preserves structure', () => {
      const messy = [
        '&lt;div class=&quot;content-intro&quot;&gt;&lt;h2&gt;About the role&lt;/h2&gt;',
        '&lt;p&gt;Build systems for agents.&lt;/p&gt;',
        '&lt;ul&gt;&lt;li data-leveltext=&quot;&quot;&gt;&lt;span class=&quot;attr&quot; data-user-id=&quot;123&quot;&gt;Python software design&lt;/span&gt;&lt;/li&gt;',
        '&lt;li&gt;Check &lt;a href=&quot;https://eur02.safelinks.protection.outlook.com/?url=https%3A%2F%2Fwww.gov.uk%2Fguidance&amp;data=05&quot;&gt;guidance&lt;/a&gt;&lt;/li&gt;&lt;/ul&gt;',
        '&lt;/div&gt; Find Jobs in United Kingdom on Arbeitnow',
      ].join('');

      const cleaned = stripHtml(messy);
      expect(cleaned).not.toMatch(/<\/?[a-z]/i);
      expect(cleaned).not.toContain('data-user-id');
      expect(cleaned).not.toContain('safelinks.protection.outlook.com');
      expect(cleaned).not.toContain('Find Jobs in United Kingdom on Arbeitnow');
      expect(cleaned).toContain('About the role');
      expect(cleaned).toContain('Build systems for agents.');
      expect(cleaned).toContain('- Python software design');
    });
  });

  describe('inferWorkMode', () => {
    it('detects hybrid work mode from job description even when location is just city', () => {
      const mode = inferWorkMode(
        'London',
        'Software Engineer - Science of Evaluation',
        false,
        'Modern central London office. Hybrid working, flexibility for occasional remote work abroad and stipends for equipment.',
      );
      expect(mode).toBe('hybrid');
    });

    it('prioritizes explicit remote flag', () => {
      expect(inferWorkMode('Berlin', 'Backend Engineer', true, 'Office in Berlin')).toBe('remote');
    });
  });

  describe('extractSalaryFromText', () => {
    it('extracts GBP salary ranges expressed with "between X and Y" or dash', () => {
      expect(
        extractSalaryFromText(
          'Most offers land between £65,000 and £145,000 made up of base salary plus technical allowance. Up to 14.75% employer contributions.',
        ),
      ).toBe('£65,000 - £145,000');

      expect(extractSalaryFromText('Compensation: $140k - $180k + equity')).toBe('$140k - $180k');
      expect(extractSalaryFromText('Salary range: ₹25 - 40 LPA')).toBe('₹25 - 40 LPA');
    });

    it('returns null when only percentages or non-salary numbers exist', () => {
      expect(
        extractSalaryFromText('Up to 14.75% employer contributions and 25 days off in 2026.'),
      ).toBeNull();
    });
  });

  describe('inferSeniority', () => {
    it('infers seniority from title or description when absent from title', () => {
      expect(inferSeniority('Staff Platform Engineer', '')).toBe('lead');
      expect(
        inferSeniority('Software Engineer', 'Looking for a senior engineer with 5+ years'),
      ).toBe('senior');
    });
  });
});
