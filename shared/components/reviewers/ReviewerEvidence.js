import { useState } from 'react';
import { normalizeAddress } from '../../../lib/utils/reviewer-address-trust';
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

export default function ReviewerEvidence({ name, email, page, paper, onVerify, disabled, busy, linksOnly = false, onClose }) {
  const publication = safeLink(paper);
  const [type, setType] = useState(page || !publication ? 'institution_page' : 'publication_corresponding_author');
  const [sources, setSources] = useState({ institution_page: page, publication_corresponding_author: publication });
  const [editing, setEditing] = useState(!page && !publication);
  const source = sources[type] || '';
  const link = type === 'institution_page' || type === 'publication_corresponding_author';
  const url = link && safeLink(source.trim());
  const ready = normalizeAddress(email) && name && (link ? url : type !== 'other' || source.trim());
  const input = 'block w-full mt-1 border border-gray-300 rounded-md bg-white p-2 text-sm';
  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-3 text-sm text-gray-900">
      {url && (
        <a className="block break-words font-medium text-blue-800 underline" href={url} target="_blank" rel="noopener noreferrer">
          {type === 'institution_page' ? 'Institution or lab page' : 'Publication'} · {new URL(url).hostname} ↗
        </a>
      )}
      {!editing && !link && <p className="break-words">{type === 'other' ? source : 'Direct correspondence'}</p>}
      <button type="button" className="text-sm text-blue-800 underline" aria-expanded={editing}
        onClick={() => setEditing(!editing)}>
        {editing ? 'Hide source details' : 'Use a different source'}
      </button>
      {editing && (
        <div className="space-y-2">
          <label className="block">Evidence checked
            <select className={input} value={type} onChange={e => setType(e.target.value)}>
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
              onChange={e => setSources({ ...sources, [type]: e.target.value })} />
          </label>
        </div>
      )}
      {!normalizeAddress(email) && <p role="alert">A valid reviewer email is required.</p>}
      {link && !url && <p>Enter the full http or https link to the page you checked.</p>}
      <p className="text-gray-700">Check that this source confirms both the reviewer and their email.</p>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
        {onClose && <button type="button" onClick={onClose} className="rounded-lg border border-gray-300 bg-white px-3 py-2 font-medium text-gray-700 hover:bg-gray-50">Cancel</button>}
        <button type="button" disabled={!ready || disabled}
          className="rounded-lg bg-gray-900 px-4 py-2 text-sm font-semibold text-white hover:bg-gray-800 disabled:opacity-50"
          onClick={e => onVerify(e, { evidenceType: type, evidenceUrl: url || null, note: link ? null : source.trim() || null })}>
          {busy ? 'Recording…' : "I've verified this reviewer"}
        </button>
      </div>
    </fieldset>
  );
}
