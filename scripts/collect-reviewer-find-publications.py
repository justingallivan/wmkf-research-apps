"""Read public PubMed search pages for the offline reviewer replay.

Input JSON: a search plan with reviewers, topics, investigators and optional
referenceQueries, or a list of explicit PubMed queries. With a search plan,
supply --proposal and --rubric to emit the literature input for
prepare-reviewer-find-publications.cjs. Raw retrieval results remain available.
Output: citation records
and per-query retrieval status. Full author names are kept for downstream
identity checks; unresolved queries never imply conflict clearance.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import time
from urllib.parse import urlencode
from urllib.request import Request, urlopen


class CitationText(HTMLParser):
    def __init__(self):
        super().__init__()
        self.active = False
        self.text = []

    def handle_starttag(self, tag, attrs):
        if tag == 'pre':
            self.active = True

    def handle_endtag(self, tag):
        if tag == 'pre':
            self.active = False

    def handle_data(self, data):
        if self.active:
            self.text.append(data)


def parse_records(page):
    parser = CitationText()
    parser.feed(page)
    records = []
    for block in re.split(r'(?=^PMID- )', ''.join(parser.text), flags=re.M):
        if not block.startswith('PMID- '):
            continue
        fields = {}
        for line in block.splitlines():
            match = re.match(r'^([A-Z0-9]{2,4})\s*- (.*)', line)
            if match:
                key, value = match.groups()
                fields.setdefault(key, []).append(value)
            elif line.startswith('      '):
                fields[key][-1] += ' ' + line.strip()
        records.append(dict(pmid=fields['PMID'][0], title=fields['TI'][0],
                            abstract=' '.join(fields.get('AB', [])), date=fields.get('DP', [''])[0],
                            authors=fields.get('FAU', []), affiliations=fields.get('AD', []),
                            fullPersonalNames=len(fields.get('FAU', [])) == len(fields.get('AU', [])) > 0,
                            doi=[s.split()[0] for s in fields.get('AID', []) if '[doi]' in s]))
    return records


def search(query):
    url = 'https://pubmed.ncbi.nlm.nih.gov/?' + urlencode(dict(term=query, format='pubmed', size=20))
    for attempt in range(2):
        try:
            with urlopen(Request(url), timeout=18) as response:
                page = response.read().decode()
            records = parse_records(page)
            status = 'records' if records else 'no records or unreadable result page'
            return dict(query=query, status=status, records=records)
        except (OSError, ValueError) as error:
            message = str(error)
            if attempt == 0:
                time.sleep(1)
    return dict(query=query, status=message, records=[])


def proposal_queries(plan):
    if isinstance(plan, list):
        return plan
    def terms(values, field):
        if not values or not all(isinstance(v, str) and v.strip() and '"' not in v for v in values):
            raise ValueError('Expected nonempty literal search terms')
        return '(' + ' OR '.join(f'"{v}"[{field}]' for v in values) + ')'
    topics = terms(plan['topics'], 'Title/Abstract')
    team = terms(plan['investigators'], 'Full Author Name')
    queries = list(plan.get('referenceQueries', []))
    for name in plan['reviewers']:
        author = terms([re.sub(r'^Dr\.\s+', '', name)], 'Full Author Name')
        queries.extend([author + ' AND ' + topics, author + ' AND ' + team])
    return queries


def literature_input(proposal, rubric, plan, results):
    slots = proposal['cases']['find']
    names = [s['name'] for s in proposal['attempts'][0]['result']['reviewerSuggestions']]
    if names != plan['reviewers'] or len(slots) != len(names):
        raise ValueError('Reviewer list must match the original Find list in order')
    records = {r['pmid']: r for result in results for r in result['records']}
    topics = [term.casefold() for term in plan['topics']]
    papers = []
    for r in records.values():
        # Refuse undated or future years. Scope collection to the replay date
        # at retrieval for current-year claims.
        if not re.match(r'^\d{4}', r['date']) or r['date'][:4] > proposal['cutoff'][:4]:
            continue
        title = r['title']
        sentences = re.split(r'(?<=[.!?])\s+', r['abstract'])
        def relevance(text):
            return sum(term in text.casefold() for term in topics)
        excerpt = max(sentences, key=relevance, default='')
        relevant = relevance(title) or relevance(excerpt)
        papers.append(dict(title=title, authors=r['authors'],
                           url=f"https://pubmed.ncbi.nlm.nih.gov/{r['pmid']}/",
                           work=(title + ' ' + excerpt).strip() if relevant else None))
    # The JS adapter binds each paper to its named author and checks each
    # investigator independently, even if the paper supplied no work evidence.
    return dict(proposal=proposal['id'], roles=rubric['roles'],
                investigators=[dict(name=n, aliases=plan.get('aliases', {}).get(n, [n]))
                               for n in plan['investigators']],
                slots=[dict(id=s['id'], papers=papers) for s in slots])


if __name__ == '__main__':
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument('query_file', type=Path)
    args.add_argument('output', type=Path)
    args.add_argument('--proposal', type=Path)
    args.add_argument('--rubric', type=Path)
    config = args.parse_args()
    if bool(config.proposal) != bool(config.rubric):
        args.error('--proposal and --rubric are used together')
    plan = json.loads(config.query_file.read_text())
    queries = proposal_queries(plan)
    with ThreadPoolExecutor(max_workers=3) as pool:
        results = list(pool.map(search, dict.fromkeys(queries)))
    with config.output.open('x') as output:
        json.dump(results, output)
    if config.proposal:
        literature = literature_input(json.loads(config.proposal.read_text()),
                                      json.loads(config.rubric.read_text()), plan, results)
        with config.output.with_suffix('.literature.json').open('x') as output:
            json.dump(literature, output)
