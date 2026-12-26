import { Injectable } from '@nestjs/common';
import PDFDocument from 'pdfkit';
import {
  TailoredCoverLetterResponse,
  TailoredResumeProjectItem,
  TailoredResumeResponse,
} from '@runglane/shared-types';
import { normalizeCoverLetterSubject } from './job-tailoring.service';

/**
 * Transliterates non-WinAnsi currency/punctuation symbols so built-in PDFKit fonts never silently drop values.
 */
function sanitizePdfText(input: string): string {
  return input
    .replace(/€\s*/g, 'EUR ')
    .replace(/₹\s*/g, 'INR ')
    .replace(/EUR\s+EUR\s+/g, 'EUR ')
    .replace(/INR\s+INR\s+/g, 'INR ')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2022/g, '-')
    .replace(/[^\x09\x0A\x0D\x20-\xFF]/g, '');
}

function resolveContactLink(segment: string): { label: string; url: string | null } {
  const clean = sanitizePdfText(segment.trim());
  if (/^https?:\/\/\S+$/i.test(clean)) {
    const label = clean.replace(/^https?:\/\/(?:www\.)?/i, '').replace(/\/+$/, '');
    return { label, url: clean };
  }
  if (/^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i.test(clean)) {
    return { label: clean, url: `mailto:${clean}` };
  }
  return { label: clean, url: null };
}

export function buildSafePdfFilename(prefix: string, company: string, title: string): string {
  const slug = `${company}-${title}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `${prefix}-${slug || 'role'}.pdf`;
}

/**
 * Renders ATS-friendly single-column PDF documents via PDFKit with preserved currencies and clickable links.
 */
@Injectable()
export class JobPdfExportService {
  async renderCoverLetterPdf(
    coverLetter: TailoredCoverLetterResponse,
    candidateHeader: { name: string; contactLine: string | null },
    job: { title: string; company: string },
  ): Promise<Buffer> {
    return this.buildPdfBuffer((doc) => {
      const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;

      doc
        .font('Helvetica-Bold')
        .fontSize(17)
        .fillColor('#111827')
        .text(sanitizePdfText(candidateHeader.name));

      if (candidateHeader.contactLine) {
        doc.moveDown(0.2);
        this.renderContactLine(doc, candidateHeader.contactLine, pageWidth, 9.2);
      }

      doc
        .moveDown(0.75)
        .moveTo(doc.page.margins.left, doc.y)
        .lineTo(doc.page.width - doc.page.margins.right, doc.y)
        .strokeColor('#D1D5DB')
        .stroke();

      doc.moveDown(1);

      if (coverLetter.subjectLine) {
        const subject = normalizeCoverLetterSubject(
          coverLetter.subjectLine,
          job,
          candidateHeader.name,
        );
        doc
          .font('Helvetica-Bold')
          .fontSize(10.2)
          .fillColor('#111827')
          .text(sanitizePdfText(`Re: ${subject}`), { width: pageWidth });
        doc.moveDown(0.85);
      }

      const rawLines = coverLetter.contentMarkdown.split(/\r?\n/);
      // Skip duplicate top name/contact lines if already rendered in the header
      let startIdx = 0;
      if (rawLines[0]?.trim() === candidateHeader.name.trim()) {
        startIdx = 1;
        if (
          candidateHeader.contactLine &&
          rawLines[1]?.trim() === candidateHeader.contactLine.trim()
        ) {
          startIdx = 2;
        }
        while (startIdx < rawLines.length && rawLines[startIdx].trim() === '') {
          startIdx++;
        }
      }

      const bodyBlocks = rawLines
        .slice(startIdx)
        .join('\n')
        .split(/\n{2,}/);
      doc.font('Helvetica').fontSize(10).fillColor('#1F2937');
      for (const block of bodyBlocks) {
        const clean = sanitizePdfText(block.trim());
        if (!clean) continue;
        doc.text(clean, { width: pageWidth, lineGap: 3 });
        doc.moveDown(0.75);
      }
    });
  }

  async renderTailoredResumePdf(resume: TailoredResumeResponse): Promise<Buffer> {
    return this.buildPdfBuffer((doc) => {
      const left = doc.page.margins.left;
      const right = doc.page.width - doc.page.margins.right;
      const pageWidth = right - left;
      const bottomLimit = doc.page.height - doc.page.margins.bottom;

      const ensureSpace = (minHeight: number) => {
        if (doc.y + minHeight > bottomLimit) {
          doc.addPage();
        }
      };

      const drawSectionHeading = (label: string, minBodyHeight = 36) => {
        ensureSpace(24 + minBodyHeight);
        doc.moveDown(0.55);
        doc
          .font('Helvetica-Bold')
          .fontSize(9.5)
          .fillColor('#111827')
          .text(label.toUpperCase(), left, doc.y, { width: pageWidth, characterSpacing: 0.6 });
        doc
          .moveDown(0.15)
          .moveTo(left, doc.y)
          .lineTo(right, doc.y)
          .lineWidth(0.75)
          .strokeColor('#CBD5E1')
          .stroke();
        doc.moveDown(0.32);
      };

      const renderBullet = (raw: string) => {
        const text = sanitizePdfText(raw);
        const bulletIndent = 11;
        doc.font('Helvetica').fontSize(9.2);
        const textHeight = doc.heightOfString(text, {
          width: pageWidth - bulletIndent,
          lineGap: 1.4,
        });
        ensureSpace(textHeight + 3);
        const startY = doc.y;
        doc.fillColor('#4B5563').text('-', left + 2, startY, { width: 8 });
        doc.fillColor('#1F2937').text(text, left + bulletIndent, startY, {
          width: pageWidth - bulletIndent,
          lineGap: 1.4,
        });
        doc.moveDown(0.18);
      };

      const renderEntryHeader = (
        primary: string,
        period?: string | null,
        secondary?: string | null,
      ) => {
        const cleanPrimary = sanitizePdfText(primary);
        const cleanPeriod = period ? sanitizePdfText(period) : '';
        ensureSpace(34);
        const rowY = doc.y;

        if (cleanPeriod) {
          doc.font('Helvetica').fontSize(8.5);
          const periodWidth = doc.widthOfString(cleanPeriod);
          const primaryMaxWidth = pageWidth - periodWidth - 14;
          doc.font('Helvetica-Bold').fontSize(10);
          const primaryWidth = doc.widthOfString(cleanPrimary);

          if (primaryWidth <= primaryMaxWidth) {
            doc.fillColor('#111827').text(cleanPrimary, left, rowY, { width: primaryMaxWidth });
            doc
              .font('Helvetica')
              .fontSize(8.5)
              .fillColor('#6B7280')
              .text(cleanPeriod, right - periodWidth, rowY + 1, { width: periodWidth });
            doc.y = rowY + doc.heightOfString(cleanPrimary, { width: primaryMaxWidth }) + 2;
          } else {
            doc.fillColor('#111827').text(cleanPrimary, left, rowY, { width: pageWidth });
            doc
              .font('Helvetica')
              .fontSize(8.5)
              .fillColor('#6B7280')
              .text(cleanPeriod, left, doc.y, { width: pageWidth });
          }
        } else {
          doc
            .font('Helvetica-Bold')
            .fontSize(10)
            .fillColor('#111827')
            .text(cleanPrimary, left, rowY, {
              width: pageWidth,
            });
        }

        if (secondary) {
          doc
            .font('Helvetica')
            .fontSize(8.5)
            .fillColor('#6B7280')
            .text(sanitizePdfText(secondary), left, doc.y, { width: pageWidth });
        }
        doc.moveDown(0.18);
      };

      const renderProjectSection = (heading: string, items: TailoredResumeProjectItem[]) => {
        if (items.length === 0) return;
        drawSectionHeading(heading, 38);
        for (const item of items) {
          ensureSpace(34);
          const cleanName = sanitizePdfText(item.name);
          const safeUrl =
            item.url && /^https?:\/\//i.test(item.url.trim()) ? item.url.trim() : null;
          const rowY = doc.y;

          if (safeUrl) {
            const linkLabel = resolveContactLink(safeUrl).label;
            doc.font('Helvetica').fontSize(8.2);
            const linkWidth = Math.min(doc.widthOfString(linkLabel), pageWidth * 0.45);
            doc
              .font('Helvetica-Bold')
              .fontSize(9.8)
              .fillColor('#111827')
              .text(cleanName, left, rowY, { width: pageWidth - linkWidth - 12 });
            doc
              .font('Helvetica')
              .fontSize(8.2)
              .fillColor('#1D4ED8')
              .text(linkLabel, right - linkWidth, rowY + 1, {
                width: linkWidth,
                link: safeUrl,
                underline: false,
                align: 'right',
              });
            doc.y = rowY + doc.heightOfString(cleanName, { width: pageWidth - linkWidth - 12 }) + 1;
          } else {
            doc
              .font('Helvetica-Bold')
              .fontSize(9.8)
              .fillColor('#111827')
              .text(cleanName, left, rowY, { width: pageWidth });
          }

          if (item.techStack) {
            doc
              .font('Helvetica')
              .fontSize(8.4)
              .fillColor('#4B5563')
              .text(sanitizePdfText(`Tech Stack: ${item.techStack}`), left, doc.y, {
                width: pageWidth,
              });
          }
          doc.moveDown(0.15);
          for (const bullet of item.bullets) {
            renderBullet(bullet);
          }
          doc.moveDown(0.28);
        }
      };

      // Candidate Header
      doc
        .font('Helvetica-Bold')
        .fontSize(18)
        .fillColor('#111827')
        .text(sanitizePdfText(resume.candidateName), left, doc.y, { width: pageWidth });
      if (resume.targetTitle) {
        doc
          .font('Helvetica-Bold')
          .fontSize(10.2)
          .fillColor('#374151')
          .text(sanitizePdfText(resume.targetTitle), left, doc.y, { width: pageWidth });
      }
      if (resume.contactLine) {
        doc.moveDown(0.18);
        this.renderContactLine(doc, resume.contactLine, pageWidth, 8.8);
      }

      // Summary
      if (resume.professionalSummary) {
        drawSectionHeading('Summary', 28);
        doc
          .font('Helvetica')
          .fontSize(9.3)
          .fillColor('#1F2937')
          .text(sanitizePdfText(resume.professionalSummary), left, doc.y, {
            width: pageWidth,
            lineGap: 1.8,
          });
      }

      // Skills
      if (resume.highlightedSkills.length > 0) {
        drawSectionHeading('Core Skills', 24);
        doc
          .font('Helvetica')
          .fontSize(9)
          .fillColor('#1F2937')
          .text(sanitizePdfText(resume.highlightedSkills.join('  |  ')), left, doc.y, {
            width: pageWidth,
            lineGap: 1.8,
          });
      }

      // Experience
      if (resume.tailoredExperiences.length > 0) {
        drawSectionHeading('Experience', 46);
        for (const exp of resume.tailoredExperiences) {
          const titleLine = [exp.title, exp.company].filter(Boolean).join(' - ');
          renderEntryHeader(titleLine, exp.period, exp.location);
          for (const bullet of exp.bullets) {
            renderBullet(bullet);
          }
          doc.moveDown(0.32);
        }
      }

      // Open-Source Contributions
      renderProjectSection('Open-Source Contributions', resume.openSource ?? []);

      // Projects
      renderProjectSection('Projects', resume.projects ?? []);

      // Education
      if (resume.education.length > 0) {
        drawSectionHeading('Education', 28);
        for (const edu of resume.education) {
          renderBullet(edu);
        }
      }

      // Certifications
      if (resume.certifications.length > 0) {
        drawSectionHeading('Certifications', 24);
        for (const cert of resume.certifications) {
          renderBullet(cert);
        }
      }

      // Languages
      const spokenLanguages = resume.languages ?? [];
      if (spokenLanguages.length > 0) {
        drawSectionHeading('Languages', 20);
        doc
          .font('Helvetica')
          .fontSize(9.1)
          .fillColor('#1F2937')
          .text(sanitizePdfText(spokenLanguages.join('  |  ')), left, doc.y, {
            width: pageWidth,
          });
      }
    });
  }

  private renderContactLine(
    doc: PDFKit.PDFDocument,
    contactLine: string,
    pageWidth: number,
    fontSize: number,
  ): void {
    const segments = contactLine
      .split('|')
      .map((s) => s.trim())
      .filter(Boolean);
    if (segments.length === 0) return;

    doc.font('Helvetica').fontSize(fontSize);
    segments.forEach((seg, idx) => {
      const { label, url } = resolveContactLink(seg);
      const isLast = idx === segments.length - 1;
      doc.fillColor(url ? '#1D4ED8' : '#4B5563').text(label, {
        width: pageWidth,
        continued: !isLast,
        link: url ?? undefined,
        underline: false,
      });
      if (!isLast) {
        doc.fillColor('#9CA3AF').text('  |  ', { continued: true, link: undefined });
      }
    });
  }

  private buildPdfBuffer(render: (doc: PDFKit.PDFDocument) => void): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({
        size: 'LETTER',
        margins: { top: 44, bottom: 44, left: 48, right: 48 },
      });
      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);
      render(doc);
      doc.end();
    });
  }
}
