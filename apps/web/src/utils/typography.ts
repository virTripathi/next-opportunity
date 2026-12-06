function decodeEntitiesOnce(input: string): string {
  return input
    .replace(/&#x([0-9a-fA-F]+);/gi, (_, hex) => {
      try {
        return String.fromCharCode(parseInt(hex, 16));
      } catch {
        return _;
      }
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      try {
        return String.fromCharCode(parseInt(dec, 10));
      } catch {
        return _;
      }
    })
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&mdash;/gi, '—')
    .replace(/&ndash;/gi, '–')
    .replace(/&hellip;/gi, '…');
}

/**
 * Normalizes entities and strips any legacy raw HTML markup into clean readable text.
 */
export function cleanTypography(text: string | null | undefined): string {
  if (!text) return '';

  let cleaned = decodeEntitiesOnce(decodeEntitiesOnce(text));

  if (/<\/?[a-z][\s\S]*?>/i.test(cleaned)) {
    cleaned = cleaned
      .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
      .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/h[1-6]>/gi, '\n\n')
      .replace(/<h[1-6][^>]*>/gi, '\n\n')
      .replace(/<\/li>/gi, '\n')
      .replace(/<li[^>]*>/gi, '\n• ')
      .replace(/<\/(p|div|tr|ul|ol|section|article|blockquote)>/gi, '\n\n')
      .replace(/<\/?[^>]+(>|$)/g, ' ');
    cleaned = decodeEntitiesOnce(cleaned).replace(/<\/?[^>]+(>|$)/g, ' ');
  }

  return cleaned
    .replace(/\uF0B7/g, '•')
    .replace(/\bFind Jobs in [A-Za-z\s,]+ on Arbeitnow\b/gi, '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t\u00A0]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
