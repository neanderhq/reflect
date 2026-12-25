import assert from 'node:assert/strict';
import { renderEmail } from '../server/email-template';
const previews = new Set<string>();
for (const kind of ['invite', 'reset', 'assignment', 'reminder', 'release']) {
  const input = { kind, url: 'https://example.test/?view=reviews&review=1', company: '東京 & <em>Demo</em> ' + 'Company'.repeat(13) };
  const m = renderEmail(input);
  const legacy = renderEmail({ ...input, format: 1 });
  assert.match(m.html, /Performance Reviews/); assert.match(m.subject, /\S/);
  assert.match(m.html, /<!doctype html><html lang="en">/);
  const preview = m.html.match(/data-email-preheader[^>]*>([^<]+)<\//)?.[1];
  assert.ok(preview && !previews.has(preview), 'distinct message preview');
  previews.add(preview);
  assert.match(m.html, /<a class="email-action" href="https:\/\/example.test\/\?view=reviews&amp;review=1"[^>]*>[A-Z]/, 'action button');
  assert.ok(m.html.includes('東京 &amp; &lt;em&gt;Demo&lt;/em&gt;') && !m.html.includes('<em>'), 'company name escaped');
  assert.match(m.text, /^Neander Performance Reviews\n/);
  assert.ok(m.text.includes(input.url) && m.text.includes(input.company), 'plain-text link and company');
  assert.equal(m.subject, legacy.subject);
  assert.equal(m.text, legacy.text);
  for (const paragraph of m.text.split('\n').filter(line=>line.startsWith('For privacy') || line.startsWith('Your ') || line.startsWith('Use this link'))) {
    assert.ok(m.html.includes(paragraph));
  }
  assert.doesNotMatch(m.html + m.text + m.subject, /Lattice|Neander(?! Performance Reviews)|Brevo/);
}
console.log('PASS: five Reflect subjects, previews, actions, escaped company, equivalent plain text and legacy copy');
