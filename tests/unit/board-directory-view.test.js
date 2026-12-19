/** @jest-environment jsdom */
import React from 'react';
import { fireEvent, screen, render } from '@testing-library/react';
import Directory from '../../shared/components/proposal-lists/Directory';

test('directory to subgroup, paginated results, flagged access, retry and search', () => {
  const items = Array.from({length:21},(_,i) => ({number:String(i), title:'Study ' + i, pi:'Investigator',
    branch:'Physical Sciences', group:'Physics', subject:'Optics', institution:'University', own:i===0, unavailable:i===0}));
  render(<Directory items={items} name="Member" endpoint="/example" />);
  fireEvent.click(screen.getByRole('button',{ name:/Physics/ }));
  expect(screen.getAllByRole('article')).toHaveLength(20);
  expect(screen.getByText('Your institution')).toBeTruthy();
  const link = screen.getByText('Retry staff PDF');
  expect(link.getAttribute('href')).toBe('/example?request=0');
  expect(link.getAttribute('target')).toBe('_blank');
  window.HTMLElement.prototype.scrollIntoView = jest.fn();
  fireEvent.click(screen.getByText('Next'));
  expect(screen.getAllByRole('article')).toHaveLength(1);
  fireEvent.click(screen.getByText('Back to disciplines'));
  fireEvent.change(screen.getByRole('searchbox'),{target:{value:'Optics Study 20'}});
  expect(screen.getByText('1 proposal')).toBeTruthy();
});

test('staff review flags independently for each recipient and issue only the selected link', async () => {
  const DirectoryStaff = require('../../shared/components/proposal-lists/DirectoryStaff').default;
  const previous = global.fetch;
  const overview = {
    edition: {items:[{number:'111',title:'Study',branch:'Life Sciences',group:'Neuroscience',institution:'University',pi:'Member'}],
      approved_at:'2026-12-11T00:00:00Z'},
    members:[{rosterId:1,email:'a@example.org',name:'First',affiliation:'university'},
      {rosterId:2,email:'b@example.org',name:'Second',affiliation:'Elsewhere'}],
    cutoff:'2027-06-10T08:00:00Z',links:[],
  };
  const actions = [];
  global.fetch = jest.fn(async (_,init) => {
    const body = JSON.parse(init.body);
    actions.push(body);
    return {ok:true,json:async()=>body.action === 'overview' ? overview : {}};
  });
  try {
    render(<DirectoryStaff cycle="J27" />);
    const member = await screen.findByLabelText(/Board member/);
    fireEvent.change(member,{target:{value:'1'}});
    expect(screen.getByRole('checkbox').checked).toBe(true);
    fireEvent.change(member,{target:{value:'2'}});
    expect(screen.getByRole('checkbox').checked).toBe(false);
    fireEvent.click(screen.getByText('Create personal link for Second'));
    await screen.findByText('Select a recipient');
    expect(actions[0]).toEqual({action:'overview',cycle:'J27'});
    expect(actions[1]).toEqual({action:'issue',cycle:'J27',rosterId:2,email:'b@example.org',cutoff:overview.cutoff,institutions:[]});
  } finally { global.fetch = previous; }
});

test('missing institution does not prevent inspection of the rest of a draft', () => {
  const item = {number:'1',title:'Study',pi:'Investigator',branch:'Life Sciences',group:'Neuroscience',subject:'Optics',institution:'School'};
  render(<Directory name="Preview" items={[item,{...item,number:'2',institution:null}]} />);
  fireEvent.click(screen.getByText('Browse all proposals'));
  expect(screen.getAllByRole('article')).toHaveLength(2);
});

test('marked tests are automatically excluded without staff acknowledgement', async () => {
  const DirectoryStaff = require('../../shared/components/proposal-lists/DirectoryStaff').default;
  const previous = global.fetch;
  const snapshot = {items:[], pending:[], incomplete:[], excluded:[
    {number:'101',reason:'marker_and_run_valid'},
    {number:'102',reason:'synthetic_run_missing_or_invalid'},
    {number:'103',reason:'ordinary_marker_with_run'},
  ]};
  global.fetch = jest.fn(async () => ({ok:true,json:async()=>({members:[], snapshot})}));
  try {
    render(<DirectoryStaff cycle="J27" />);
    fireEvent.click(await screen.findByText('Check proposals and PDFs'));
    const summary = await screen.findByText('2 test requests automatically excluded');
    expect(summary.closest('details').open).toBe(false);
    expect(summary.closest('details').textContent).toContain('#101, #102');
    expect(screen.getByText(/uncertain test status/).closest('details').textContent).toContain('#103');
    expect(screen.getByText('Approve directory').disabled).toBe(false);
  } finally { global.fetch = previous; }
});

test('preparation offers one action and preserves results through a failed approval and status refresh', async () => {
  const DirectoryStaff = require('../../shared/components/proposal-lists/DirectoryStaff').default;
  const previous = global.fetch;
  const overview = { members:[], cutoff:'2027-06-11T08:00:00Z' };
  const snapshot = {items:[], pending:['123'], incomplete:[], excluded:[], hash:'checked'};
  const confirm = jest.spyOn(window,'confirm').mockReturnValue(true);
  global.fetch = jest.fn(async (_,init) => {
    const {action} = JSON.parse(init.body);
    if (action === 'approve') throw new Error('Check interrupted');
    return {ok:true,json:async()=>action === 'check' ? {snapshot} : overview};
  });
  try {
    render(<DirectoryStaff cycle="J27" />);
    const start = await screen.findByText('Check proposals and PDFs');
    expect(screen.getAllByRole('button')).toEqual([start]);
    expect(screen.queryByText(/access expires|copy each|refresh status/i)).toBeNull();
    fireEvent.click(start);
    await screen.findByText('Approve directory');
    expect(screen.queryByText('Check again')).toBeNull();
    fireEvent.click(screen.getByText('Approve directory'));
    await screen.findByText('Showing the last completed check.');
    expect(screen.getByText(/until marked ready: 123/)).toBeTruthy();
    fireEvent.click(await screen.findByText('Refresh status'));
    confirm.mockRestore();
    await screen.findByText(/Review the results/);
    expect(screen.getByText(/until marked ready: 123/)).toBeTruthy();
  } finally { global.fetch = previous; }
});

test('only approved directories offer Check again and replacements require explicit approval', async () => {
  const DirectoryStaff = require('../../shared/components/proposal-lists/DirectoryStaff').default;
  const previous = global.fetch;
  const confirm = jest.spyOn(window,'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  const actions = [];
  const edition = {revision:'v1',items:[],approved_at:'2026-12-11T00:00:00Z'};
  const snapshot = {items:[], pending:[], incomplete:[], excluded:[], hash:'draft'};
  global.fetch = jest.fn(async (_,init) => {
    const body = JSON.parse(init.body);
    actions.push(body);
    return {ok:true,json:async()=>body.action === 'check' ? {snapshot} : {edition,members:[]}};
  });
  try {
    render(<DirectoryStaff cycle="J27" />);
    fireEvent.click(await screen.findByText('Check again'));
    fireEvent.click(await screen.findByText('Discard replacement'));
    expect(actions.map(a=>a.action)).toEqual(['overview','check']);
    fireEvent.click(screen.getByText('Check again'));
    fireEvent.click(await screen.findByText('Approve replacement'));
    expect(actions.at(-1)).toEqual({action:'check',cycle:'J27',revision:'v1'});
    expect(screen.queryByText('Check again')).toBeNull();
    fireEvent.click(screen.getByText('Approve replacement'));
    await screen.findByText('Check again');
    expect(actions.at(-2)).toEqual({action:'replace',cycle:'J27',hash:'draft',revision:'v1',checkInComplete:true,acknowledged:[]});
    expect(actions.at(-1)).toEqual({action:'overview',cycle:'J27'});
  } finally { global.fetch = previous; confirm.mockRestore(); }
});
