"""Score sealed D26 retrieval decisions against the separately frozen ledger."""
import hashlib
import html
import json
import re
import sys
from collections import Counter
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote


def digest(data):
    return hashlib.sha256(data).hexdigest()


def read(file, expected=None):
    data = file.read_bytes()
    if expected:
        assert digest(data) == expected, file
    return json.loads(data)


class PageText(HTMLParser):
    def __init__(self):
        super().__init__()
        self.parts = []
        self.hidden = 0

    def handle_starttag(self, tag, attrs):
        if tag in ('script', 'style'):
            self.hidden += 1
        if self.hidden:
            return
        attrs = dict(attrs)
        href = attrs.get('href') or ''
        if href.lower().startswith('mailto:'):
            self.parts.append(unquote(href[7:].split('?')[0]))
        encoded = attrs.get('data-cfemail')
        if encoded:
            try:
                raw = bytes.fromhex(encoded)
                self.parts.append(bytes(x ^ raw[0] for x in raw[1:]).decode())
            except (ValueError, IndexError):
                pass

    def handle_endtag(self, tag):
        if tag in ('script', 'style'):
            self.hidden = max(0, self.hidden - 1)

    def handle_data(self, data):
        if not self.hidden:
            self.parts.append(data)


def page_matches(root, mode, pages, gold):
    urls = []
    for page in pages:
        if not gold or not page.get('hash'):
            continue
        key = digest((page['domain'] + '|' + page['url']).encode())
        cached = read(root / 'caches' / f'{mode}-page-{key}.json')
        assert digest(cached['text'].encode()) == page['hash']
        parser = PageText()
        parser.feed(cached['text'])
        visible = html.unescape(' '.join(parser.parts)).casefold()
        if re.search(r'(?<![\w.+-])' + re.escape(gold) + r'(?![\w.-]\w)', visible):
            urls.append(page['finalUrl'])
    return urls


def normalized(address):
    return (address or '').strip().casefold()


def score(root, mode):
    outputs = root.parent
    manifest = read(root / 'manifest.json')
    sealed = read(root / f'{mode}-seal.json')
    files = dict(sealed['hashes'])
    assert len(files) == len(sealed['hashes']) == 291
    assert files.keys() == manifest['contactInputs'].keys()
    for filename, expected in manifest['frozen'].items():
        read(outputs / filename, expected)
    reference = read(outputs / 'd26-adjudicated-replay/ledger.json', manifest['referenceSha256'])
    labels = {(r['proposal'], r['slot']): r for r in reference}
    assert len(labels) == 291
    policy = read(outputs / 'd26-contact-policy/ledger.json')
    wrong = {(r['proposal'], r['slot']): normalized(r['prior_primary']) for r in policy if r['known_wrong_original']}
    diagnostic = (outputs / 'd26-find-ownership-blind/held-diagnostic/findings.md').read_text()
    subgroup = set()
    for line in diagnostic.splitlines():
        fields = [s.strip() for s in line.strip('|').split('|')]
        if len(fields) == 7 and fields[2] == 'search' and fields[3] in {
            'No institution domain', 'Domain search returned no visited page',
            'No exact address observed on cached pages', 'No successful page fetch'
        }:
            subgroup.add(tuple(fields[:2]))
    assert len(subgroup) == 24
    counts, residual = Counter(), Counter()
    report = []
    shared_hashes = dict(read(root / 'live-seal.json')['hashes']) if mode == 'independent' else {}
    parser_controls = dict(read(root / 'independent-seal.json')['hashes']) if mode == 'parser' else {}
    parser_changes = []
    timeout_outcomes = Counter()
    window_changes = []
    for filename, expected in sorted(files.items()):
        inp = read(root / 'inputs' / filename, manifest['contactInputs'][filename])
        row = read(root / mode / filename, expected)
        key = row['proposal'], row['slot']
        assert key == (inp['n'], inp['id'])
        assert row['fingerprint'] == sealed['fingerprint']
        label = labels.pop(key)
        eligible = label['ordinary_invitation_review']
        gold = normalized(label['verified_primary_or_adjudicated_contact']) if eligible else ''
        b, t = row['baseline'], row['treatment']
        assert b['holds'] == t['holds']
        added = row['recovery']['pages']
        existed = b.get('pageTrace', [])
        observed = page_matches(root, 'independent' if mode == 'parser' else mode, added, gold)
        prior = page_matches(root, 'live' if mode in ('independent', 'parser') else mode, existed, gold)
        fetched = [p['finalUrl'] for p in added if p.get('hash')]
        counts['extra_pages_fetched'] += len(fetched)
        counts['slots_with_extra_pages'] += bool(fetched)
        counts['extra_pages_show_gold_slots'] += bool(observed)
        if mode in ('live', 'independent', 'parser'):
            counts['first_observed_gold_slots'] += bool(observed and not prior)
        names = {label['replay_name'], row['name'].removeprefix('Dr. '), label['frozen_name'].removeprefix('Dr. ')}
        diagnostic_case = any((key[0], n) in subgroup for n in names)
        counts['subgroup'] += diagnostic_case
        counts['subgroup_reached'] += diagnostic_case and bool(fetched)
        counts['subgroup_shows_gold'] += diagnostic_case and bool(observed)
        counts['eligible'] += eligible
        counts['gold'] += bool(gold)
        for arm, decision in [('baseline', b), ('retrieval', t)]:
            address = normalized(decision['primary'])
            correct = bool(gold and gold == address)
            counts[arm + '_correct_primary'] += correct
            counts[arm + '_correct_ready'] += correct and decision['action'] == 'ready'
            counts[arm + '_eligible_ready_unconfirmed'] += eligible and decision['action'] == 'ready' and not correct
            counts[arm + '_excluded_with_ready_contact'] += not eligible and decision['action'] == 'ready'
            counts[arm + '_wrong_original_primary'] += key in wrong and wrong[key] == address
        changed = (b['primary'], b['action']) != (t['primary'], t['action'])
        ready = t['action'] == 'ready' and normalized(t['primary']) == gold and bool(gold)
        baseline_ready = bool(gold and normalized(b['primary']) == gold and b['action'] == 'ready')
        if eligible:
            transition = {(True, True): 'both_ready', (True, False): 'baseline_only_ready',
                          (False, True): 'retrieval_only_ready', (False, False): 'neither_ready'}
            counts[transition[baseline_ready, ready]] += 1
        new_ready = ready and not baseline_ready
        counts['changed'] += changed
        counts['subgroup_new_ready'] += diagnostic_case and new_ready
        if names.isdisjoint({'Carrie Bearden', 'Charles Gerfen'}):
            counts['ready_gain_excluding_parent_domain_cases'] += int(ready) - int(bool(gold and normalized(b['primary']) == gold and b['action'] == 'ready'))
        counts['new_unconfirmed_or_wrong'] += changed and (not gold or normalized(t['primary']) != gold)
        counts['ineligible_changes'] += changed and not eligible
        counts['lost_correct_primary'] += bool(gold and normalized(b['primary']) == gold and normalized(t['primary']) != gold)
        if mode == 'parser':
            control = read(root / 'independent' / filename, parser_controls[filename])
            assert control['baseline'] == b and control['recovery']['pages'] == added
            old = control['treatment']
            assert old['holds'] == t['holds']
            was_correct = bool(gold and normalized(old['primary']) == gold)
            was_ready = was_correct and old['action'] == 'ready'
            counts['dedicated_window_correct_ready'] += was_ready
            counts['lost_correct_primary_vs_dedicated_window'] += was_correct and normalized(t['primary']) != gold
            counts['lost_ready_vs_dedicated_window'] += was_ready and not ready
            if old != t:
                parser_changes.append((key[0], row['name'], t['primary'], row['recovery']['profile']['sourceUrl']))
        reason = row['recovery']['status']
        if mode == 'independent':
            shared = read(root / 'live' / filename, shared_hashes[filename])
            assert shared['baseline'] == b and shared['baselineInstitutions'] == row['baselineInstitutions']
            assert shared['treatment']['holds'] == t['holds'] and row['availableMs'] == 18000
            old = shared['treatment']
            old_ready = bool(gold and old['action'] == 'ready' and normalized(old['primary']) == gold)
            if eligible and shared['recovery']['status'] == 'timeout':
                timeout_outcomes[reason] += 1
            if old_ready != ready:
                window_changes.append((key[0], row['name'], shared['recovery']['status'], reason, ready))
            counts['ready_gained_vs_shared_window'] += ready and not old_ready
            counts['ready_lost_vs_shared_window'] += old_ready and not ready
        if eligible and not ready:
            if reason == 'no_proof':
                reason += (' / exact address on fetched page' if observed else
                           ' / fetched without exact address' if fetched else ' / no added page fetched')
            residual[reason] += 1
        report.append({'proposal': key[0], 'slot': key[1], 'reviewer': row['name'], 'changed': changed,
                       'eligible': eligible, 'reference': gold, 'baseline': [b['primary'], b['action']],
                       'retrieval': [t['primary'], t['action']], 'result': reason,
                       'additional_pages': added, 'additional_pages_showing_reference': observed,
                       'baseline_pages_showing_reference': prior, 'diagnostic_case': diagnostic_case})
    assert not labels and counts['subgroup'] == 24
    (root / f'{mode}-scored-rows.json').write_text(json.dumps(report, indent=2, ensure_ascii=False))
    lines = [f'# D26 {mode} comparison', '', f'Sealed {sealed["finished"]}. All 291 rows checked.', '',
             '| Measure | Slots or requests |', '|---|---:|']
    counts['known_wrong_originals_checked'] = len(wrong)
    counts['distinct_people_changed_by_name'] = len({r['reviewer'] for r in report if r['changed']})
    counts['proposals_with_changes'] = len({r['proposal'] for r in report if r['changed']})
    for k in ['both_ready', 'baseline_only_ready', 'retrieval_only_ready', 'neither_ready']:
        counts.setdefault(k, 0)
    lines.extend(f'| {k.replace("_", " ")} | {v} |' for k, v in counts.items())
    lines.extend(['', '## Changed contacts', '', '| Proposal | Reviewer | Before | After |', '|---|---|---|---|'])
    for r in report:
        if r['changed']:
            lines.append(f'| {r["proposal"]} | {r["reviewer"]} | {r["baseline"]} | {r["retrieval"]} |')
    lines.extend(['', '## Eligible slots still without a reference-matched ready contact', ''])
    lines.extend(f'- {n} — {reason}' for reason, n in residual.most_common())
    if mode == 'parser':
        lines.extend(['', '## Changes from the dedicated-window parser control', '',
                      '| Proposal | Reviewer | Address | Evidence |', '|---|---|---|---|'])
        lines.extend(f'| {proposal} | {name} | {address} | [Institutional page]({url}) |'
                     for proposal, name, address, url in parser_changes)
    if mode == 'independent':
        lines.extend(['', '## Dedicated versus shared 18-second windows', '',
                      'Each lookup starts from the identical sealed Factory baseline. The second retrieval pass used fresh provider responses, so the difference includes source and latency variation.', '',
                      '| Proposal | Reviewer | Shared result | Dedicated result | Correct contact-ready change |',
                      '|---|---|---|---|---|'])
        for proposal, name, old, new, gained in window_changes:
            lines.append(f'| {proposal} | {name} | {old} | {new} | {"gained" if gained else "lost"} |')
        lines.extend(['', '### Previously timed-out eligible slots', ''])
        lines.extend(f'- {n} — {status}' for status, n in timeout_outcomes.most_common())
    lines.extend(['', '## Two historical parent-domain cases', ''])
    for r in report:
        if r['reviewer'].removeprefix('Dr. ') in {'Carrie Bearden', 'Charles Gerfen'}:
            lines.append(f'- {r["reviewer"]} — {r["baseline"][1]} to {r["retrieval"][1]}.')
    lines.extend(['', '## Pre-existing ready contacts outside the eligible reference match', ''])
    for r in report:
        address, action = r['baseline']
        if action == 'ready' and (not r['eligible'] or normalized(address) != r['reference']):
            why = 'eligible with a different or unconfirmed address' if r['eligible'] else 'excluded at the proposal level'
            lines.append(f'- {r["proposal"]} {r["reviewer"]} — {why}.')
    lines.extend(['', 'Page counts use successfully fetched content. Showing the address means that the reference appeared in visible text, a mail link, or a decoded Cloudflare email attribute. A directory can display a correct address without binding it to the named person. Counts of pages include repeat appearances across reviewer slots. Contact readiness and proposal-level eligibility are separate decisions.', '',
                  'The JSON alongside this report records all 291 decisions, the verified sources attempted, their final URLs and content hashes, and the additional pages displaying the reference.'])
    (root / f'{mode}-comparison.md').write_text('\n'.join(lines) + '\n')
    print(dict(counts))


if __name__ == '__main__':
    score(Path(sys.argv[1]), sys.argv[2])
