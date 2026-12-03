/** @jest-environment jsdom */
import { Editor } from '@tiptap/core';
import { render } from '@testing-library/react';
import StaffText from '../../shared/components/workbench/StaffText';
import { STAFF_TEXT_EXTENSIONS } from '../../shared/components/workbench/StaffTextEditor';
import { docJsonToStaffModel, staffModelToDocJson } from '../../shared/utils/staff-text';
import { readStaffValue, serializeStaffHtml, staffVisibleText, staffValueToHtml } from '../../shared/utils/staff-html';
import { validateStaffHtml } from '../../lib/services/workbench/validate-staff-html';

const original = '<p><strong>Staff</strong> compared <em>Quercus alba</em> &amp; <u>A. Smith</u>.<br>ThF<sup>+</sup>, H<sub>2</sub>O &lt; 5.</p><p>**literal**</p>';
test('formatted fixture survives load, staff edit, server validation and readback', () => {
  const editor = new Editor({ extensions: STAFF_TEXT_EXTENSIONS, content: staffModelToDocJson(readStaffValue(original)) });
  editor.commands.focus('end');
  editor.commands.insertContent(' revised');
  const saved = serializeStaffHtml(docJsonToStaffModel(editor.getJSON()));
  expect(saved).toBe(original.replace('literal**', 'literal** revised'));
  validateStaffHtml('html-1', saved, 10000);
  expect(staffValueToHtml(saved)).toBe(saved);
  const { container } = render(<StaffText value={saved} />);
  for (const [tag, text] of Object.entries({ strong: 'Staff', em: 'Quercus alba', u: 'A. Smith', sup: '+', sub: '2' })) {
    expect(container.querySelector(tag)).toHaveTextContent(text);
  }
  expect(container.querySelectorAll('p')).toHaveLength(2);
  expect(container.querySelector('br')).toBeTruthy();
  expect(container).toHaveTextContent('ThF+, H2O < 5.');
  expect(container).toHaveTextContent('**literal** revised');
  editor.destroy();
});
test.each(['', '<p></p>', '<p><br></p>', '<p>&nbsp;</p>'])('visibly blank fragments normalize to empty storage', input => {
  expect(staffVisibleText(input)).toBe('');
  expect(staffValueToHtml(input)).toBe('');
});
test('unsupported attributes and elements render as literal text and fail canonical validation', () => {
  const value = '<p><a href="/example">example</a></p>';
  expect(render(<StaffText value={value} />).container.querySelector('a')).toBeNull();
  expect(staffVisibleText(value)).toBe(value);
  expect(() => validateStaffHtml('html-1', value, 10000)).toThrow();
});
test('stored length includes entity expansion and paragraph tags', () => {
  const value = staffValueToHtml('&'.repeat(10));
  expect(value).toHaveLength(57);
  validateStaffHtml('html-1', value, 57);
  expect(() => validateStaffHtml('html-1', value, 56)).toThrow();
});
test('editor aliases and numeric entities normalize once', () => {
  const stored = staffValueToHtml('<p><b>10</b> <i>oak</i> &#x2264; 5 &amp;lt;</p>');
  expect(stored).toBe('<p><strong>10</strong> <em>oak</em> ≤ 5 &amp;lt;</p>');
  expect(staffValueToHtml(stored)).toBe(stored);
});
test('reads benign intake HTML variants and still requires canonical staff saves', () => {
  const input = '\n<P>10<SUP>&minus;6</SUP><br />A &times; B</P>\n<p>oak&rsquo;s</p>\n';
  const expected = '<p>10<sup>−6</sup><br>A × B</p><p>oak’s</p>';
  expect(staffValueToHtml(input)).toBe(expected);
  expect(() => validateStaffHtml('html-1', input, 10000)).toThrow();
  validateStaffHtml('html-1', expected, 10000);
});
