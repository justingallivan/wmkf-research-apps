/** @jest-environment jsdom */
import React from 'react';
import { fireEvent, screen, render, waitFor } from '@testing-library/react';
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
    expect(actions[0]).toEqual({action:'overview',cycle:'J27', kind:'courtesy'});
    expect(actions[1]).toEqual({action:'issue',cycle:'J27', kind:'courtesy',rosterId:2,email:'b@example.org',cutoff:overview.cutoff,institutions:[]});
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
    expect(actions.at(-1)).toEqual({action:'check',cycle:'J27', kind:'courtesy',revision:'v1'});
    expect(screen.queryByText('Check again')).toBeNull();
    fireEvent.click(screen.getByText('Approve replacement'));
    await screen.findByText('Check again');
    expect(actions.at(-2)).toEqual({action:'replace',cycle:'J27', kind:'courtesy',hash:'draft',revision:'v1',checkInComplete:true,acknowledged:[]});
    expect(actions.at(-1)).toEqual({action:'overview',cycle:'J27', kind:'courtesy'});
  } finally { global.fetch = previous; confirm.mockRestore(); }
});

describe('emailing a personal link', () => {
  const DirectoryStaff = () => require('../../shared/components/proposal-lists/DirectoryStaff').default;
  const edition = {items:[{number:'111',title:'Study',branch:'Life Sciences',group:'Neuroscience',institution:'University',pi:'Member'}],
    approved_at:'2026-12-11T00:00:00Z', revision:'v1'};
  const link = {id:'l1', name:'Ada Board', email:'ada@example.org', institutions:[], expiresAt:'2027-06-10T07:00:00Z', url:'https://apps.example.org/external/proposal-list/directory/t'};
  let previous;
  beforeEach(() => { previous = global.fetch; window.confirm = jest.fn(() => true); });
  afterEach(() => { global.fetch = previous; });

  function serve(overview, replies = {}) {
    const actions = [];
    global.fetch = jest.fn(async (_, init) => {
      const body = JSON.parse(init.body);
      actions.push(body);
      const reply = body.action === 'overview' ? overview : (replies[body.action] || {});
      // A fresh object per response, as over the network.
      return {ok:true,status:200,json:async()=>JSON.parse(JSON.stringify(reply))};
    });
    return actions;
  }

  test('the CSO edits, previews and sends; the panel then shows it as emailed', async () => {
    const base = {edition, cutoff:link.expiresAt, members:[], links:[link], canSend:true, emailStatus:{}};
    const actions = serve(base, {
      'email-template': {subject:'Proposals', message:'Dear {{name}},'},
      'prepare-email': {operationId:'op1', previewHash:'h1', to:'ada@example.org', from:'cso@example.org', subject:'Proposals', html:'<p>Dear Ada Board,</p>', toSender:false},
      'send-email': {send:{state:'sent'}},
    });
    const Staff = DirectoryStaff();
    render(<Staff cycle="J27" />);
    fireEvent.click(await screen.findByText('Email this link'));
    const subject = await screen.findByLabelText('Subject');
    fireEvent.change(subject, {target:{value:'Proposals for June'}});
    fireEvent.click(screen.getByText('Preview email'));
    expect(await screen.findByText(/ada@example.org · /)).toBeTruthy();
    expect(screen.getByTitle('Email preview for Ada Board').getAttribute('sandbox')).toBe('');
    expect(actions.find(a => a.action === 'prepare-email')).toEqual({action:'prepare-email', cycle:'J27', kind:'courtesy', linkId:'l1', subject:'Proposals for June', message:'Dear {{name}},'});
    // After sending, the overview says it was emailed.
    base.emailStatus = {l1:{state:'sent', sentAt:'2027-01-05T00:00:00Z'}};
    fireEvent.click(screen.getByText('Send email'));
    expect(await screen.findByText(/^Emailed /)).toBeTruthy();
    expect(actions.find(a => a.action === 'send-email')).toEqual({action:'send-email', cycle:'J27', kind:'courtesy', operationId:'op1', previewHash:'h1'});
    expect(screen.queryByText('Email this link')).toBeNull();
  });

  test('outside Production the preview says the email goes to the sender', async () => {
    serve({edition, cutoff:link.expiresAt, members:[], links:[link], canSend:true, emailStatus:{}}, {
      'email-template': {subject:'S', message:'M'},
      'prepare-email': {operationId:'op1', previewHash:'h1', to:'cso@example.org', from:'cso@example.org', subject:'S', html:'', toSender:true},
    });
    const Staff = DirectoryStaff();
    render(<Staff cycle="J27" />);
    fireEvent.click(await screen.findByText('Email this link'));
    fireEvent.click(await screen.findByText('Preview email'));
    expect(await screen.findByText('Outside Production, this email goes to you only.')).toBeTruthy();
  });

  test('a waiting send offers Check again and Mark as sent, never a new email', async () => {
    const actions = serve({edition, cutoff:link.expiresAt, members:[], links:[link], canSend:true,
      emailStatus:{l1:{state:'send_requested', operationId:'op1', previewHash:'h1'}}});
    const Staff = DirectoryStaff();
    render(<Staff cycle="J27" />);
    expect(await screen.findByText(/waiting for confirmation from Dynamics/)).toBeTruthy();
    expect(screen.queryByText('Email this link')).toBeNull();
    expect(screen.queryByText('Mark as sent by hand')).toBeNull();
    fireEvent.click(screen.getByText('Mark as sent'));
    await screen.findByText(/waiting for confirmation/);
    expect(actions.some(a => a.action === 'mark-email-sent' && a.operationId === 'op1')).toBe(true);
    // The first Check again is the waiting email's; the other prepares a replacement edition.
    await waitFor(() => expect(screen.getByText('Refresh status')).toBeTruthy()); // the refresh after Mark as sent is done
    fireEvent.click(screen.getAllByText('Check again')[0]);
    await screen.findByText('Email confirmed as sent.');
    expect(actions.find(a => a.action === 'send-email')).toEqual({action:'send-email', cycle:'J27', kind:'courtesy', operationId:'op1', previewHash:'h1', reconcileOnly:true});
  });

  test('sent by hand is recorded after confirmation; staff who may not send see status only', async () => {
    const actions = serve({edition, cutoff:link.expiresAt, members:[], links:[link], canSend:true, emailStatus:{}});
    const Staff = DirectoryStaff();
    const { unmount } = render(<Staff cycle="J27" />);
    fireEvent.click(await screen.findByText('Mark as sent by hand'));
    await screen.findByText('Email this link');
    expect(actions.some(a => a.action === 'sent-by-hand' && a.linkId === 'l1' && a.cycle === 'J27')).toBe(true);
    unmount();
    serve({edition, cutoff:link.expiresAt, members:[], links:[link], canSend:false, emailStatus:{l1:{state:'sent_by_hand', byHand:true}}});
    render(<Staff cycle="J27" />);
    expect(await screen.findByText('Sent by hand.')).toBeTruthy();
    expect(screen.queryByText('Email this link')).toBeNull();
  });
});

test('changing cycle starts a fresh panel; a late answer for the old cycle never shows', async () => {
  const DirectoryStaff = require('../../shared/components/proposal-lists/DirectoryStaff').default;
  const previous = global.fetch;
  const pending = {};
  const make = (cycle) => ({edition:{items:[{number:cycle === 'J27' ? '111' : '222',title:'Study',branch:'B',group:'G',institution:'U',pi:'P'}],approved_at:'2026-12-11T00:00:00Z'},
    cutoff:'2027-06-10T07:00:00Z', members:[], canSend:false, emailStatus:{},
    links:[{id:cycle, name:cycle === 'J27' ? 'June Person' : 'December Person', email:'x@example.org', institutions:[], expiresAt:'2027-06-10T07:00:00Z', url:'https://a/b'}]});
  global.fetch = jest.fn((_, init) => {
    const body = JSON.parse(init.body);
    return new Promise(resolve => { pending[body.cycle] = () => resolve({ok:true,status:200,json:async()=>make(body.cycle)}); });
  });
  function Host({ cycle }) { return <DirectoryStaff key={cycle} cycle={cycle} />; }
  try {
    const view = render(<Host cycle="J27" />);
    view.rerender(<Host cycle="D27" />);
    pending.D27();
    expect((await screen.findAllByText(/December Person/)).length).toBeGreaterThan(0);
    expect(screen.getByText('December 2027 Board directory')).toBeTruthy();
    pending.J27();
    await new Promise(r => setTimeout(r, 0));
    expect(screen.queryByText(/June Person/)).toBeNull();
    expect(JSON.parse(global.fetch.mock.calls[1][1].body)).toEqual({action:'overview', cycle:'D27', kind:'courtesy'});
  } finally { global.fetch = previous; }
});

describe('institution common names', () => {
  const items = [
    { number: '1', title: 'Optics study', institution: 'Boston University', formalName: 'Trustees of Boston University', pi: 'Lead', branch: 'B', group: 'G', subject: 'S' },
    { number: '2', title: 'Other study', institution: 'Rice University', pi: 'Lead', branch: 'B', group: 'G', subject: 'S' },
  ];

  test('a search for the formal name finds the proposal shown under its common name', () => {
    render(<Directory name="Ada" items={items} />);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'trustees' } });
    expect(screen.getByText('Optics study')).toBeTruthy();
    expect(screen.queryByText('Other study')).toBeNull();
    expect(screen.getByText(/Boston University · Lead/)).toBeTruthy();
  });

  test('a roster affiliation written as the formal name pre-ticks the common name, and the filter finds it', async () => {
    const DirectoryStaff = require('../../shared/components/proposal-lists/DirectoryStaff').default;
    const previous = global.fetch;
    const overview = { edition: { items, approved_at: '2026-12-11T00:00:00Z' }, cutoff: '2027-06-10T08:00:00Z', canSend: false, emailStatus: {}, links: [],
      members: [{ rosterId: 1, email: 'a@example.org', name: 'First', affiliation: 'trustees of boston university' }] };
    const actions = [];
    global.fetch = jest.fn(async (_, init) => { const body = JSON.parse(init.body); actions.push(body);
      return { ok: true, status: 200, json: async () => (body.action === 'overview' ? JSON.parse(JSON.stringify(overview)) : {}) }; });
    try {
      render(<DirectoryStaff cycle="J27" />);
      fireEvent.change(await screen.findByLabelText(/Board member/), { target: { value: '1' } });
      expect(screen.getByRole('checkbox', { name: /Boston University/ }).checked).toBe(true);
      expect(screen.getByRole('checkbox', { name: /Rice University/ }).checked).toBe(false);
      fireEvent.change(screen.getByLabelText('Filter institutions'), { target: { value: 'Trustees' } });
      expect(screen.getAllByRole('checkbox').map(box => box.parentElement.textContent.trim())).toEqual(['Boston University']);
      fireEvent.click(screen.getByText('Create personal link for First'));
      await screen.findByText('Select a recipient');
      expect(actions.find(a => a.action === 'issue')).toMatchObject({ rosterId: 1, institutions: ['Boston University'] });
    } finally { global.fetch = previous; }
  });

  test('the staff preview flags a proposal for a link saved under the formal name', async () => {
    const DirectoryStaff = require('../../shared/components/proposal-lists/DirectoryStaff').default;
    const previous = global.fetch;
    const overview = { edition: { items, approved_at: '2026-12-11T00:00:00Z' }, members: [], cutoff: '2027-06-10T08:00:00Z', canSend: false, emailStatus: {},
      links: [{ id: 'l1', name: 'Ada Board', email: 'ada@example.org', institutions: ['Trustees of Boston University'], expiresAt: '2027-06-10T07:00:00Z', url: 'https://a/b' }] };
    global.fetch = jest.fn(async () => ({ ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(overview)) }));
    try {
      render(<DirectoryStaff cycle="J27" />);
      fireEvent.click(await screen.findByText('Preview directory for Ada Board'));
      fireEvent.click(screen.getByText('Browse all proposals'));
      expect(screen.getAllByText('Your institution')).toHaveLength(1);
    } finally { global.fetch = previous; }
  });
});

describe('Scored proposals (plan step B)', () => {
  const DirectoryStaff = () => require('../../shared/components/proposal-lists/DirectoryStaff').default;
  const item = {number:'111',title:'Study',branch:'Life Sciences',group:'Neuroscience',institution:'University',pi:'Member'};
  let previous;
  beforeEach(() => { previous = global.fetch; });
  afterEach(() => { global.fetch = previous; });

  test('the reader shows two sections by recommendation, and says when none are shared', () => {
    // Opposing recommendations share a discipline, so only the section keeps them apart.
    const items = [{...item, recommendation:'invite'}, {...item, number:'112', title:'Other', recommendation:'do-not-invite'},
      {...item, number:'113', title:'Third', recommendation:'invite'}];
    const { unmount } = render(<Directory kind="scored" items={items} name="Member" cycleLabel="June 2027" />);
    expect(screen.getByRole('heading', {level:1, name:'Scored research proposals'})).toBeTruthy();
    expect(screen.queryByText(/go forward/)).toBeNull();
    const sections = screen.getAllByRole('heading', {level:2}).map(h => h.textContent);
    expect(sections).toEqual(['Recommended to invite2', 'Recommended not to invite1']);
    const titles = () => screen.getAllByRole('heading', {level:3}).map(h => h.textContent);
    // Picking the same discipline inside each section keeps to that section.
    fireEvent.click(screen.getAllByRole('button', {name:/Life Sciences/})[0]);
    expect(screen.getByRole('heading', {name:'2 proposals'})).toBeTruthy();
    expect(titles()).toEqual(['Study', 'Third']);
    expect(screen.getByLabelText('Recommendation').value).toBe('Recommended to invite');
    fireEvent.click(screen.getByText('Back to disciplines'));
    fireEvent.click(screen.getAllByRole('button', {name:/Life Sciences/})[1]);
    expect(screen.getByRole('heading', {name:'1 proposal'})).toBeTruthy();
    expect(titles()).toEqual(['Other']);
    expect(screen.getByLabelText('Recommendation').value).toBe('Recommended not to invite');
    // Search covers both sections.
    fireEvent.click(screen.getByText('Back to disciplines'));
    fireEvent.change(screen.getByRole('searchbox'), {target:{value:'other'}});
    expect(screen.getByRole('heading', {name:'1 proposal'})).toBeTruthy();
    expect(screen.getByText('Recommended not to invite', {selector:'p'})).toBeTruthy();
    unmount();
    const one = render(<Directory kind="scored" items={[items[0]]} name="Member" cycleLabel="June 2027" />);
    expect(screen.getByText('No proposals in this section.')).toBeTruthy();
    one.unmount();
    render(<Directory kind="scored" items={[]} name="Member" cycleLabel="June 2027" />);
    expect(screen.getByText(/No proposals are shared on this page right now/)).toBeTruthy();
    expect(screen.queryByRole('searchbox')).toBeNull();
  });

  test('with no recommendation recorded yet the check shows the empty state and cannot be approved', async () => {
    const actions = [];
    const snapshot = {items:[], pending:['9'], incomplete:[], excluded:[], notScored:['5','6'], unscored:[], awaitingRecommendation:[], unrecognised:[], hash:'h'};
    global.fetch = jest.fn(async (_,init) => {
      const body = JSON.parse(init.body);
      actions.push(body);
      return {ok:true,json:async()=>body.action === 'overview' ? {edition:null,links:[],members:[]} : {snapshot}};
    });
    const Staff = DirectoryStaff();
    render(<Staff cycle="J27" kind="scored" />);
    expect(await screen.findByRole('heading', {name:'June 2027 Scored proposals'})).toBeTruthy();
    fireEvent.click(await screen.findByText('Check proposals and PDFs'));
    expect(await screen.findByText(/No June 2027 proposals have a recommendation to Chairs yet/)).toBeTruthy();
    expect(screen.getByText('0 recommended to invite · 0 recommended not to invite · 2 Not Scored · 1 not marked ready')).toBeTruthy();
    expect(screen.getByText('Approve Scored proposals').disabled).toBe(true);
    expect(actions.map(a => a.kind)).toEqual(['scored','scored']);
  });

  test.each([['unscored', /No scoring decision yet/], ['awaitingRecommendation', /no recommendation to Chairs yet: 7/], ['unrecognised', /not recognised: 7/]])(
    'a ready proposal in %s holds approval and is named', async (key, text) => {
      const snapshot = {items:[{...item, recommendation:'invite'}], pending:[], incomplete:[], excluded:[], notScored:[],
        unscored:[], awaitingRecommendation:[], unrecognised:[], [key]:['7'], hash:'h'};
      global.fetch = jest.fn(async (_,init) => {
        const body = JSON.parse(init.body);
        return {ok:true,json:async()=>body.action === 'overview' ? {edition:null,links:[],members:[]} : {snapshot}};
      });
      const Staff = DirectoryStaff();
      render(<Staff cycle="J27" kind="scored" />);
      fireEvent.click(await screen.findByText('Check proposals and PDFs'));
      expect(await screen.findByText(text)).toBeTruthy();
      expect(screen.getByText(/Record them in Dynamics/)).toBeTruthy();
      expect(screen.getByText('1 recommended to invite · 0 recommended not to invite · 0 Not Scored · 0 not marked ready')).toBeTruthy();
      expect(screen.getByText('Approve Scored proposals').disabled).toBe(true);
    });

  test('an empty replacement warns that it withdraws every Scored proposal and can be approved', async () => {
    const snapshot = {items:[], pending:[], incomplete:[], excluded:[], notScored:['111'], unscored:[], awaitingRecommendation:[], unrecognised:[], hash:'h'};
    global.fetch = jest.fn(async (_,init) => {
      const body = JSON.parse(init.body);
      return {ok:true,json:async()=>body.action === 'overview'
        ? {edition:{items:[item], approved_at:'2027-01-20T00:00:00Z', revision:'r1'}, links:[], members:[], cutoff:'2027-06-10T08:00:00Z'}
        : {snapshot}};
    });
    const Staff = DirectoryStaff();
    render(<Staff cycle="J27" kind="scored" />);
    fireEvent.click(await screen.findByText('Check again'));
    expect(await screen.findByText(/No proposals have a recommendation to Chairs now/)).toBeTruthy();
    expect(screen.getByText(/withdraws every Scored proposal from all active links/)).toBeTruthy();
    expect(screen.getByText('Approve replacement').disabled).toBe(false);
  });

  test('a Scored link takes the badge from the roster, with no flag step', async () => {
    const actions = [];
    const overview = {edition:{items:[item], approved_at:'2027-01-20T00:00:00Z', revision:'r1'}, links:[],
      members:[{rosterId:1,email:'a@example.org',name:'First',affiliation:'University'}], cutoff:'2027-06-10T08:00:00Z'};
    global.fetch = jest.fn(async (_,init) => {
      const body = JSON.parse(init.body);
      actions.push(body);
      return {ok:true,json:async()=>body.action === 'overview' ? overview : {}};
    });
    const Staff = DirectoryStaff();
    render(<Staff cycle="J27" kind="scored" />);
    fireEvent.change(await screen.findByLabelText(/Board member/),{target:{value:'1'}});
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.getByText(/matches this affiliation exactly/)).toBeTruthy();
    fireEvent.click(screen.getByText('Create personal link for First'));
    await waitFor(() => expect(actions.find(a => a.action === 'issue')).toEqual(
      {action:'issue',cycle:'J27',kind:'scored',rosterId:1,email:'a@example.org',cutoff:overview.cutoff,institutions:[]}));
  });
});

test('feedback goes straight to the PDFs and only offers search on longer lists', () => {
  const items = Array.from({ length: 11 }, (_, i) => ({ number: String(i), title: 'Study ' + i, institution: 'University' }));
  const view = count => <Directory kind="feedback" name="Advisor" items={items.slice(0, count)} endpoint="/personal" />;
  const { rerender } = render(view(1));
  expect(screen.getByText('Request for feedback')).toBeTruthy();
  expect(screen.queryByRole('searchbox')).toBeNull();
  expect(screen.getByRole('link').getAttribute('href')).toBe('/personal?request=0');
  rerender(view(11));
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Study 10' } });
  expect(screen.getByRole('link').getAttribute('href')).toBe('/personal?request=10');
});
