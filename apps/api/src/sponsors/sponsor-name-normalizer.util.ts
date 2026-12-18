const LEGAL_SUFFIXES = new Set([
  'limited',
  'ltd',
  'llc',
  'llp',
  'lp',
  'inc',
  'incorporated',
  'corp',
  'corporation',
  'co',
  'company',
  'plc',
  'bv',
  'nv',
  'gmbh',
  'ag',
  'sarl',
  'sas',
  'sa',
  'pty',
  'pte',
  'ab',
  'aps',
  'as',
  'sro',
  'kk',
  'oy',
  'oyj',
  'ug',
  'sp',
  'zoo',
  'kft',
  'the',
]);

/**
 * Normalizes a legal or trading company name for cross-register matching.
 * Strips diacritics, legal entity suffixes (e.g., "B.V.", "Pty Ltd", "Inc."), and punctuation.
 */
export function normalizeCompanyForSponsorMatch(name: string): string {
  const cleaned = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(
      /\b(?:b\.?\s*v\.?|n\.?\s*v\.?|p\.?\s*l\.?c\.?|a\/s|pty\.?\s*ltd\.?|pte\.?\s*ltd\.?|co\.?,?\s*ltd\.?)(?=\s|$)/gi,
      ' ',
    )
    .replace(/&/g, ' and ')
    .replace(/\.(com|io|co|ai|org|net|nl|uk|au)\b/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return '';

  const tokens = cleaned.split(' ').filter(Boolean);
  while (tokens.length > 1 && LEGAL_SUFFIXES.has(tokens[tokens.length - 1])) {
    tokens.pop();
  }
  if (tokens.length > 1 && tokens[0] === 'the') {
    tokens.shift();
  }

  return tokens.join(' ');
}

/**
 * RFC 4180 compliant CSV parser handling quoted fields, embedded newlines, and escaped quotes.
 */
export function parseCsvRows(csvText: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  const text = csvText.charCodeAt(0) === 0xfeff ? csvText.slice(1) : csvText;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\n') {
      row.push(field.trim());
      if (row.some((c) => c.length > 0)) {
        rows.push(row);
      }
      row = [];
      field = '';
    } else if (ch !== '\r') {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    if (row.some((c) => c.length > 0)) {
      rows.push(row);
    }
  }

  return rows;
}

export type JdSponsorshipSignal = 'explicit_yes' | 'explicit_no' | 'neutral';

const EXPLICIT_NO_PATTERNS = [
  /\b(?:unable|cannot|can't|do not|does not|will not|won't|not able)\s+(?:to\s+)?(?:offer|provide|sponsor)\s+(?:a\s+)?(?:visa\s+)?sponsorship\b/i,
  /\bno\s+visa\s+sponsorship\b/i,
  /\bvisa\s+sponsorship\s+(?:is\s+)?not\s+(?:available|offered|provided|supported)\b/i,
  /\bwithout\s+(?:requiring\s+)?(?:visa\s+)?sponsorship\b/i,
  /\bmust\s+(?:already\s+)?(?:have|hold|possess)\s+(?:the\s+)?(?:legal\s+)?(?:right\s+to\s+work|work\s+authorization|work\s+rights)\b/i,
  /\bno\s+sponsorship\s+available\b/i,
];

const EXPLICIT_YES_PATTERNS = [
  /\bvisa\s+sponsorship\s+(?:is\s+)?(?:available|offered|provided|included|supported)\b/i,
  /\b(?:we|company)\s+(?:can|will|do)\s+(?:offer|provide)\s+(?:a\s+)?visa\s+sponsorship\b/i,
  /\bwe\s+sponsor\s+(?:work\s+)?visas?\b/i,
  /\b(?:sponsorship|relocation)\s+(?:package\s+)?(?:available|provided)\b/i,
  /\bh-?1b\s+sponsorship\s+(?:available|provided)\b/i,
];

export function detectJdSponsorshipSignal(description?: string | null): JdSponsorshipSignal {
  if (!description || !description.trim()) {
    return 'neutral';
  }
  for (const pat of EXPLICIT_NO_PATTERNS) {
    if (pat.test(description)) {
      return 'explicit_no';
    }
  }
  for (const pat of EXPLICIT_YES_PATTERNS) {
    if (pat.test(description)) {
      return 'explicit_yes';
    }
  }
  return 'neutral';
}
