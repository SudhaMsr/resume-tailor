'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { itemsToText } = require('../web/shared/pdftext');
const { parseCvText } = require('../web/shared/parse');

// pieces shaped like pdf.js getTextContent() items: str, transform [a,b,c,d,x,y], width, height
const piece = (str, x, y, width, height = 11) => ({ str, transform: [height, 0, 0, height, x, y], width, height });
// one text line made of several pieces, as PDFs often split words and styles
const line = (y, ...parts) => parts.map(([s, x, w, h]) => piece(s, x, y, w, h));

const items = [
  ...line(780, ['Sam', 72, 40, 16], [' ', 112, 4, 16], ['Student', 116, 70, 16]),
  ...line(762, ['sam@example.com', 72, 90], [' | ', 165, 14], ['+44 7700 900123', 180, 80]),
  ...line(720, ['Experience', 72, 60]),
  ...line(704, ['Data Analyst Intern', 72, 100], ['June 2025 - September 2025', 400, 130]),
  ...line(690, ['Northwind Analytics, Remote', 72, 140]),
  ...line(676, ['•', 80, 4], ['Built a dashboard that three teams used', 92, 190]),
  ...line(662, ['•', 80, 4], ['Cleaned 50,000 records with ', 92, 130], ['Python', 223, 35]),
  ...line(620, ['Education', 72, 55]),
  ...line(604, ['University of Examplehampton', 72, 150], ['Sep 2022 - Jun 2025', 400, 95]),
  ...line(590, ['BSc Computer Science', 72, 110]),
  ...line(550, ['Skills', 72, 30]),
  ...line(536, ['Languages: Python, SQL', 72, 110]),
];

test('pdf.js pieces become lines in reading order, with words rejoined', () => {
  const text = itemsToText([...items].reverse());       // order of pieces must not matter
  const lines = text.split('\n');
  assert.strictEqual(lines[0], 'Sam Student');
  assert.match(lines[1], /^sam@example\.com \| \+44 7700 900123$/);
  assert.ok(lines.includes('• Built a dashboard that three teams used'));
  assert.ok(lines.includes('• Cleaned 50,000 records with Python'));
  assert.match(text, /Data Analyst Intern {4}June 2025 - September 2025/);   // wide gap kept wide
  assert.ok(lines.includes(''));                                            // big vertical gap -> blank line
});

test('text from a PDF page is parsed into CV sections', () => {
  const { cv } = parseCvText(itemsToText(items));
  assert.strictEqual(cv.basics.name, 'Sam Student');
  assert.strictEqual(cv.basics.email, 'sam@example.com');
  assert.strictEqual(cv.experience.length, 1);
  assert.strictEqual(cv.experience[0].role, 'Data Analyst Intern');
  assert.strictEqual(cv.experience[0].bullets.length, 2);
  assert.strictEqual(cv.education.length, 1);
  assert.ok(cv.skills.some((s) => /Python/.test(s.items)));
});

test('empty and odd pieces are ignored', () => {
  assert.strictEqual(itemsToText([]), '');
  assert.strictEqual(itemsToText([piece('', 0, 0, 0), piece('   ', 0, 0, 5), null]), '');
});
