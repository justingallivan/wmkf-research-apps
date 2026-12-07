import Layout from '../shared/components/Layout';
import RequireAppAccess from '../shared/components/RequireAppAccess';
import ProposalLists from '../shared/components/proposal-lists/ProposalLists';

export default function ProposalListsPage() {
  return <RequireAppAccess appKey="reviewers"><Layout title="Share Proposals"><ProposalLists /></Layout></RequireAppAccess>;
}
