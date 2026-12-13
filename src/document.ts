import {
  AlignmentType,
  Document,
  ExternalHyperlink,
  Footer,
  HeadingLevel,
  Packer,
  PageNumber,
  Paragraph,
  TextRun,
} from 'docx'
import type { Chapter } from '../shared/types'

function richLine(line: string) {
  return line
    .split(/(https?:\/\/[^\s<>"']+)/gi)
    .filter(Boolean)
    .map((part) => {
      if (/^https?:\/\//i.test(part)) {
        try {
          const link = new URL(part)
          return new ExternalHyperlink({
            link: link.href,
            children: [new TextRun({ text: part, style: 'Hyperlink' })],
          })
        } catch {
          /* Keep malformed links as plain text. */
        }
      }
      return new TextRun(part)
    })
}

export function createDocument(chapters: Chapter[]) {
  const paragraphs: Paragraph[] = [
    new Paragraph({ text: 'SAMARPANA', spacing: { after: 80 }, keepNext: true, style: 'Club' }),
    new Paragraph({
      text: 'Domain handover guide',
      heading: HeadingLevel.TITLE,
      keepNext: true,
      spacing: { after: 340 },
    }),
  ]
  for (const [d, domain] of chapters.entries()) {
    paragraphs.push(
      new Paragraph({
        text: d + 1 + '. ' + domain.name,
        heading: HeadingLevel.HEADING_1,
        spacing: { before: d ? 360 : 0, after: 120 },
        keepNext: true,
      }),
    )
    if (!domain.tasks.length) paragraphs.push(new Paragraph({ text: 'No tasks recorded.' }))
    domain.tasks.forEach((task, t) => {
      paragraphs.push(
        new Paragraph({
          text: d + 1 + '.' + (t + 1) + '  ' + task.title,
          heading: HeadingLevel.HEADING_2,
          spacing: { before: 240, after: 90 },
          keepNext: task.sections.length > 0,
        }),
      )
      for (const section of task.sections) {
        if (!section.text.trim()) continue
        paragraphs.push(
          new Paragraph({
            children: [new TextRun({ text: section.heading, bold: true })],
            keepNext: true,
            spacing: { before: 70, after: 30 },
          }),
        )
        for (const line of section.text.split(/\r?\n/)) {
          paragraphs.push(
            new Paragraph({
              children: richLine(line),
              spacing: { after: 65, line: 290 },
              widowControl: true,
            }),
          )
        }
      }
    })
  }
  return new Document({
    creator: 'Samarpana',
    title: 'Samarpana — Domain handover guide',
    styles: {
      default: {
        document: { run: { font: 'Calibri', size: 23, color: '222C39' } },
        title: { run: { font: 'Calibri', bold: true, size: 42, color: '172335' } },
        heading1: { run: { font: 'Calibri', bold: true, size: 33, color: '172335' } },
        heading2: { run: { font: 'Calibri', bold: true, size: 27, color: '233648' } },
      },
      paragraphStyles: [
        {
          id: 'Club',
          name: 'Club',
          basedOn: 'Normal',
          run: { bold: true, size: 21, color: '465972', characterSpacing: 25 },
        },
      ],
    },
    sections: [
      {
        properties: {
          page: {
            size: { width: 11906, height: 16838 },
            margin: { top: 1100, right: 1200, bottom: 1150, left: 1200 },
          },
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({
                    children: ['Page ', PageNumber.CURRENT, ' of ', PageNumber.TOTAL_PAGES],
                    size: 19,
                    color: '526173',
                  }),
                ],
              }),
            ],
          }),
        },
        children: paragraphs,
      },
    ],
  })
}

export async function downloadGuide(chapters: Chapter[], consolidated: boolean) {
  const blob = await Packer.toBlob(createDocument(chapters))
  const a = document.createElement('a')
  const domain = consolidated
    ? 'All-Domains'
    : chapters[0].name
        .trim()
        .replace(/[^a-z0-9]+/gi, '-')
        .slice(0, 60)
  a.href = URL.createObjectURL(blob)
  a.download = 'Samarpana-' + (domain || 'Domain') + '-Handover.docx'
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}
