import Link from "next/link";
import { ArrowUpRight, ChevronRight, Terminal } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { StatusBadge, type DeploymentStatus } from "./StatusBadge";

export interface DeploymentRecord {
  id: string;
  projectName: string;
  status: DeploymentStatus;
  createdAt: string;
  liveUrl?: string | null;
  commitSha?: string | null;
  gitRef?: string | null;
  pullRequest?: number | null;
  trigger?: string | null;
}

function revisionText(record: DeploymentRecord) {
  if (record.pullRequest) return `PR #${record.pullRequest}`;
  if (record.gitRef) return record.gitRef.replace(/^refs\/(heads|tags)\//, "");
  return record.trigger === "GITHUB_PUSH" ? "GitHub push" : "Manual deployment";
}

export function DeploymentLedger({ records }: { records: DeploymentRecord[] }) {
  return (
    <div className="workspace-ledger-frame">
      <table className="workspace-ledger" role="table">
        <caption className="sr-only">Recent deployments, newest first</caption>
        <thead role="rowgroup"><tr role="row">
          <th scope="col" role="columnheader">Project and revision</th>
          <th scope="col" role="columnheader">Status</th>
          <th scope="col" role="columnheader">Created</th>
          <th scope="col" role="columnheader"><span className="sr-only">Actions</span></th>
        </tr></thead>
        <tbody role="rowgroup">
          {records.map((record) => {
            const deployment = `/dashboard/deployments/${record.id}`;
            return (
              <tr key={record.id} role="row">
                <td className="workspace-ledger-release" role="cell">
                  <Link href={deployment} className="workspace-ledger-name">{record.projectName}<ChevronRight size={15} aria-hidden="true" /></Link>
                  <div className="workspace-ledger-source">
                    <span>{revisionText(record)}</span>
                    <code>{record.commitSha?.slice(0, 7) ?? record.id.slice(0, 8)}</code>
                  </div>
                </td>
                <td className="workspace-ledger-status" role="cell"><StatusBadge status={record.status} /></td>
                <td className="workspace-ledger-timestamp" role="cell">
                  <time dateTime={record.createdAt}>{formatDistanceToNow(new Date(record.createdAt), { addSuffix: true })}</time>
                </td>
                <td className="workspace-ledger-actions" role="cell">
                  <div>
                    <Link href={`/dashboard/logs?deploymentId=${record.id}`} title="Explore logs" aria-label={`Explore logs for ${record.projectName}`}><Terminal size={16} aria-hidden="true" /></Link>
                    {record.liveUrl && <a href={record.liveUrl} target="_blank" rel="noreferrer" title="Open live deployment" aria-label={`Open live deployment for ${record.projectName}`}><ArrowUpRight size={16} aria-hidden="true" /></a>}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
