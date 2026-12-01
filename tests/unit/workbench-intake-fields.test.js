/** @jest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import { ApplicantAnswers, IntakeFindings, KeywordsCard } from '../../shared/components/workbench/IntakeFields';

const present = {
  status: 'present',
  methodology: 'Radar on rovers.', personnel: null, rationale: 'Would locate old ice.',
  fitAssessment: 'Fit', fitRationale: 'Instrument development serves the question.',
  scientificQuestion: 'Where does old ice survive?', aiUse: null,
  fieldKeywords: JSON.stringify({ schema: 'wmkf-keywords/1', primary: { term: 'Glaciology', id: 'row-id-1' }, runner_up: null, secondary: [], objects: [], other: [] }),
  methodsKeywords: null,
};

test('intake findings show Claude\'s rationale and the fit check, with no flags item; Methodology and Personnel moved to the one-page card', () => {
  render(<IntakeFindings intake={present} />);
  expect(screen.getByText('Would locate old ice.')).toBeInTheDocument();
  expect(screen.queryByText('Radar on rovers.')).toBeNull();
  expect(screen.queryByText('Methodology')).toBeNull();
  expect(screen.queryByText('Personnel')).toBeNull();
  expect(screen.getByText('Fit')).toBeInTheDocument();
  expect(screen.getByText('Instrument development serves the question.')).toBeInTheDocument();
  expect(screen.queryAllByText('Not yet generated.')).toHaveLength(0);
  expect(screen.queryByText('Flags')).toBeNull();
});

test('an unavailable read says it could not load, never that nothing was generated', () => {
  render(<><IntakeFindings intake={{ status: 'unavailable' }} /><KeywordsCard intake={{ status: 'unavailable' }} /></>);
  expect(screen.getAllByText('Couldn’t load the intake fields for this request.')).toHaveLength(2);
  expect(screen.queryByText('Not yet generated.')).toBeNull();
});

test('keywords render terms without ids; missing methods are not yet generated', () => {
  const { container } = render(<KeywordsCard intake={present} />);
  expect(screen.getByText('Glaciology')).toBeInTheDocument();
  expect(container.textContent).not.toMatch(/row-id-1/);
  expect(screen.getByText('Not yet generated.')).toBeInTheDocument();
});

test('unreadable keywords say so', () => {
  render(<KeywordsCard intake={{ ...present, fieldKeywords: '{broken' }} />);
  expect(screen.getByText('Couldn’t read the field keywords.')).toBeInTheDocument();
});

test('applicant answers are folded and show blanks as not provided', () => {
  render(<ApplicantAnswers intake={present} />);
  const summary = screen.getByText('Applicant’s summary answers');
  expect(summary.closest('details')).not.toHaveAttribute('open');
  fireEvent.click(summary);
  expect(screen.getByText('Where does old ice survive?')).toBeInTheDocument();
  expect(screen.getAllByText('Not provided.').length).toBeGreaterThan(0);
});

test('nothing renders without an intake block (pre-2027 requests)', () => {
  const { container } = render(<><IntakeFindings intake={undefined} /><KeywordsCard intake={undefined} /><ApplicantAnswers intake={undefined} /></>);
  expect(container).toBeEmptyDOMElement();
});

test('DOIs in applicant answers link to doi.org; surrounding punctuation stays as text', () => {
  render(<ApplicantAnswers intake={{
    status: 'present',
    publications: 'Smith 2024, 10.1038/s41586-024-07000-1. Also (doi: 10.1002/anie.202301234), and 10.1016/S0140-6736(20)30183-5;',
    scientificQuestion: 'Where does old ice survive?',
  }} />);
  const links = screen.getAllByRole('link');
  expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
    ['10.1038/s41586-024-07000-1', 'https://doi.org/10.1038/s41586-024-07000-1'],
    ['10.1002/anie.202301234', 'https://doi.org/10.1002/anie.202301234'],
    ['10.1016/S0140-6736(20)30183-5', 'https://doi.org/10.1016/S0140-6736(20)30183-5'],
  ]);
  links.forEach((a) => {
    expect(a).toHaveAttribute('target', '_blank');
    expect(a).toHaveAttribute('rel', 'noopener noreferrer');
  });
  expect(links[0].closest('p').textContent).toBe('Smith 2024, 10.1038/s41586-024-07000-1. Also (doi: 10.1002/anie.202301234), and 10.1016/S0140-6736(20)30183-5;');
  expect(screen.getByText('Where does old ice survive?').querySelector('a')).toBeNull();
});

test('the runner-up is the first Secondary chip and is not repeated', () => {
  const fieldKeywords = JSON.stringify({
    schema: 'wmkf-keywords/1',
    primary: { term: 'Geochemistry' },
    runner_up: { term: 'Astronomy and Astrophysics' },
    secondary: [{ term: 'Paleoclimatology' }, { term: 'Astronomy and Astrophysics' }, { term: 'Geology and Geophysics' }],
    objects: [], other: [],
  });
  const { container } = render(<KeywordsCard intake={{ ...present, fieldKeywords }} />);
  const chips = [...screen.getByText('Secondary').parentElement.querySelectorAll('li')].map((li) => li.textContent);
  expect(chips).toEqual(['Astronomy and Astrophysics', 'Paleoclimatology', 'Geology and Geophysics']);
  expect(container.textContent.match(/Astronomy and Astrophysics/g)).toHaveLength(1);
  expect(screen.getByText('Geochemistry')).toBeInTheDocument();
});

test('a runner-up not listed as secondary still shows as the first Secondary chip', () => {
  const fieldKeywords = JSON.stringify({ schema: 'wmkf-keywords/1', primary: { term: 'Glaciology' }, runner_up: { term: 'Oceanography' }, secondary: [], objects: [], other: [] });
  render(<KeywordsCard intake={{ ...present, fieldKeywords }} />);
  const chips = [...screen.getByText('Secondary').parentElement.querySelectorAll('li')].map((li) => li.textContent);
  expect(chips).toEqual(['Oceanography']);
});

test('objects of study and other terms render under Methods keywords, after the methods', () => {
  const fieldKeywords = JSON.stringify({ schema: 'wmkf-keywords/1', primary: { term: 'Geochemistry' }, runner_up: null, secondary: [], objects: [{ term: 'Sun and heliosphere' }], other: ['speleothems'] });
  const methodsKeywords = JSON.stringify({ schema: 'wmkf-methods/1', methods: [{ term: 'Mass spectrometry' }] });
  render(<KeywordsCard intake={{ ...present, fieldKeywords, methodsKeywords }} />);
  const fieldItem = screen.getByText('Field keywords').parentElement;
  const methodsItem = screen.getByText('Methods keywords').parentElement;
  expect(fieldItem.textContent).not.toMatch(/Objects of study|Other terms|Sun and heliosphere|speleothems/);
  expect(methodsItem.textContent).toBe('Methods keywordsMass spectrometryObjects of studySun and heliosphereOther termsspeleothems');
});
