// Stateless Streamable HTTP. The metadata GET never accepts or returns grant data.
import { withDalContext } from '../../../lib/dataverse/core/context';
import {
  discussionConfig,
  discussionActor,
  verifyProposalToken,
} from '../../../lib/services/workbench/discussion/access';
import { tools, callTool } from '../../../lib/services/workbench/discussion/tools';

export const config = { api: { bodyParser: { sizeLimit: '48kb' } } };
export const maxDuration = 60;
const versions = ['2025-11-25', '2025-06-18', '2025-03-26'];
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  try {
    const cfg = discussionConfig(req);
    if (!cfg) return res.status(404).end();
    if (req.headers.origin && req.headers.origin !== 'https://claude.ai' && req.headers.origin !== cfg.origin)
      return res.status(403).end();
    if (req.method === 'GET' && req.query.metadata === '1') {
      return res.json({
        resource: cfg.resource,
        authorization_servers: [cfg.issuer],
        scopes_supported: [cfg.scope],
        bearer_methods_supported: ['header'],
      });
    }
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return res.status(405).end();
    }
    const oid = await verifyProposalToken(req.headers.authorization, cfg).catch(() => null);
    if (!oid) {
      res.setHeader(
        'WWW-Authenticate',
        `Bearer resource_metadata="${cfg.resource}?metadata=1", scope="${cfg.scope}"`,
      );
      return res.status(401).end();
    }
    const actor = await discussionActor(cfg, oid);
    if (!actor) return res.status(403).end();
    if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) return res.status(415).end();
    const version = req.headers['mcp-protocol-version'];
    if (version && !versions.includes(version)) return res.status(400).end();
    const { jsonrpc, id, method, params } = req.body || {};
    if (jsonrpc !== '2.0' || typeof method !== 'string') return res.status(400).end();
    if (id === undefined && method.startsWith('notifications/')) return res.status(202).end();
    if (!Number.isSafeInteger(id) && typeof id !== 'string') return res.status(400).end();
    const reply = (result) => res.json({ jsonrpc, id, result });
    switch (method) {
      case 'initialize':
        return reply({
          protocolVersion: versions.includes(params?.protocolVersion) ? params.protocolVersion : versions[0],
          capabilities: { tools: {} },
          serverInfo: { name: 'WMKF Workbench', version: '1.0.0' },
        });
      case 'ping':
        return reply({});
      case 'tools/list':
        return reply({ tools });
      case 'tools/call':
        return reply(await withDalContext('proposal-discussion-tool', () => callTool(actor, params)));
      default:
        return res.json({ jsonrpc, id, error: { code: -32601, message: 'Unknown method' } });
    }
  } catch {
    return res.status(503).json({ error: 'Proposal discussion unavailable.' });
  }
}
