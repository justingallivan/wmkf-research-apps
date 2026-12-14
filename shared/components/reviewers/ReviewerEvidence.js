import { useState } from 'react';
import { ContactParser } from '../../../lib/utils/contact-parser';

function safeLink(value) {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password
      && url.href.length <= 2000 ? url.href : '';
  } catch {
    return '';
  }
}

// A suggested source is a starting point. Only an explicit staff check supplies evidence.
export function suggestedPage(candidate) {
  const evidence = candidate.contactEnrichment?.emailEvidence;
  return [evidence?.sourceKind === 'institution_page' && evidence.sourceUrl, candidate.facultyPageUrl, candidate.website, candidate.contactEnrichment?.website]
    .map(safeLink).find(url => url && !ContactParser.isDocumentUrl(url)) || '';
}

export default function ReviewerEvidence({ name, email, page, paper, checked, onChange, disabled, linksOnly = false }) {
  const [type, setType] = useState(page ? 'institution_page' : 'publication_corresponding_author');
  const [sources, setSources] = useState({ institution_page: page, publication_corresponding_author: safeLink(paper) });
  const source = sources[type] || '';
  const link = type === 'institution_page' || type === 'publication_corresponding_author';
  const url = link && safeLink(source.trim());
  const ready = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && name && (link ? url : type !== 'other' || source.trim());
  const input = 'block w-full mt-1 border border-gray-300 rounded-md bg-white p-2 text-sm';
  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-3 text-sm text-gray-900">
      <legend className="font-semibold">Independent confirmation</legend>
      <label className="block">Evidence checked
        <select className={input} value={type} onChange={e => { onChange(null); setType(e.target.value); }}>
          <option value="institution_page">Institution or lab page</option>
          <option value="publication_corresponding_author">Corresponding-author publication</option>
          {!linksOnly && <option value="direct_correspondence">Direct correspondence</option>}
          {!linksOnly && <option value="other">Other evidence</option>}
        </select>
      </label>
      <label className="block">
        {link ? 'Evidence link' : type === 'other' ? 'What did you check?' : 'Note (optional)'}
        <input type={link ? 'url' : 'text'} maxLength={link ? 2000 : 1000} className={input}
          value={source} placeholder={link ? 'https://…' : undefined}
          onChange={e => { onChange(null); setSources({ ...sources, [type]: e.target.value }); }} />
      </label>
      {url ? (
        <a className="block break-all text-blue-800 underline" href={url} target="_blank" rel="noopener noreferrer">
          Open {new URL(url).hostname} in a new tab ↗
        </a>
      ) : link && <p className="text-gray-700">Enter the full http or https link to the page you checked.</p>}
      <label className="flex items-start gap-2 rounded-lg bg-blue-50 p-3 text-blue-950">
        <input type="checkbox" className="mt-1 h-4 w-4 shrink-0" disabled={!ready} checked={checked}
          onChange={e => onChange(e.target.checked ? {
            evidenceType: type, evidenceUrl: url || null, note: link ? null : source.trim() || null,
          } : null)} />
        <span className="break-words min-w-0">I checked this source and confirmed that {email || 'the address above'} belongs to {name}, the reviewer I intend to invite.</span>
      </label>
    </fieldset>
  );
}
