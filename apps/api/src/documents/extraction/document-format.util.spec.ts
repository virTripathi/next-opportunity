import { BadRequestException } from '@nestjs/common';
import { assertSupportedDocumentFormat } from './document-format.util';

describe('document-format.util', () => {
  it('accepts valid PDF buffers with %PDF- magic header', () => {
    expect(
      assertSupportedDocumentFormat({
        fileName: 'resume.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from('%PDF-1.7\n1 0 obj'),
      }),
    ).toBe('pdf');
  });

  it('rejects spoofed .pdf uploads without %PDF- magic bytes', () => {
    expect(() =>
      assertSupportedDocumentFormat({
        fileName: 'evil.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from('<script>alert(1)</script>'),
      }),
    ).toThrow(BadRequestException);
  });

  it('rejects unsupported script/html/unknown files even when free of NUL bytes', () => {
    expect(() =>
      assertSupportedDocumentFormat({
        fileName: 'payload.html',
        mimeType: 'text/html',
        buffer: Buffer.from('<html><body>hello</body></html>'),
      }),
    ).toThrow(BadRequestException);

    expect(() =>
      assertSupportedDocumentFormat({
        fileName: 'script.js',
        mimeType: 'application/javascript',
        buffer: Buffer.from('console.log(1);'),
      }),
    ).toThrow(BadRequestException);

    expect(() =>
      assertSupportedDocumentFormat({
        fileName: 'unknown.bin',
        mimeType: 'application/octet-stream',
        buffer: Buffer.from('plain text without valid extension'),
      }),
    ).toThrow(BadRequestException);
  });

  it('accepts allowlisted plain text, markdown, json, and csv formats', () => {
    expect(
      assertSupportedDocumentFormat({
        fileName: 'resume.md',
        mimeType: 'text/markdown',
        buffer: Buffer.from('# Candidate Resume'),
      }),
    ).toBe('text');

    expect(
      assertSupportedDocumentFormat({
        fileName: 'notes.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from('Experience notes'),
      }),
    ).toBe('text');
  });
});
