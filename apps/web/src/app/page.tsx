import Link from "next/link";
import { Activity, ArrowDownRight, ArrowRight, ArrowUpRight, Box, GitBranch, GitFork, Terminal } from "lucide-react";
import { ReleaseDiagram } from "@/components/landing/ReleaseDiagram";
import { MobileReleaseNav } from "@/components/landing/MobileReleaseNav";
import { Wordmark } from "@/components/ui/Wordmark";

const repository = "https://github.com/JainMehul05/CloudScale-project";
const capabilities = [
  { icon: GitBranch, title: "Source and previews", description: "Deploy from a GitHub branch. Connect the GitHub App to build on pushes and preview pull requests in isolated workloads.", href: "/dashboard/projects", destination: "Open projects" },
  { icon: Terminal, title: "Logs and lifecycle", description: "Stream build logs, trace a failure to its deployment, and start, stop, or restart owned workloads.", href: "/dashboard/logs", destination: "Open Logs Explorer" },
  { icon: Activity, title: "Deployment health", description: "Review release outcomes and processing time. Enable the optional metrics, tracing, and alerting stack when you need it.", href: "/dashboard/monitoring", destination: "Open monitoring" },
];

export default function HomePage() {
  return (
    <div className="release-site">
      <a className="skip-link" href="#main-content">Skip to main content</a>
      <header className="release-header">
        <div className="release-wrap release-nav">
          <Link href="/" aria-label="CloudScale home"><Wordmark /></Link>
          <nav className="release-nav-main" aria-label="Main navigation">
            <a href="#workflow">Workflow</a>
            <a href="#capabilities">Capabilities</a>
            <a href={repository}>GitHub <ArrowUpRight size={13} aria-hidden="true" /></a>
          </nav>
          <div className="release-nav-actions">
            <Link href="/auth/signin">Sign in</Link>
            <Link className="release-button release-button-small" href="/auth/register">Get started <ArrowUpRight size={15} aria-hidden="true" /></Link>
            <MobileReleaseNav repository={repository} />
          </div>
        </div>
      </header>

      <main id="main-content">
        <section className="release-hero">
          <div className="release-wrap release-hero-grid">
            <div className="release-pitch">
              <p className="release-kicker"><i aria-hidden="true" /> Self-hosted deployment platform</p>
              <h1>From source<br /> to <span>service.</span></h1>
              <p className="release-lede">Deploy GitHub projects as Docker workloads. Follow every release from checkout to health check, on infrastructure you control.</p>
              <div className="release-hero-actions">
                <Link className="release-button" href="/auth/register">Deploy a project <ArrowUpRight size={18} aria-hidden="true" /></Link>
                <a className="release-text-link" href="#workflow">See the workflow <ArrowDownRight size={16} aria-hidden="true" /></a>
              </div>
            </div>
            <ReleaseDiagram />
          </div>
          <div className="release-wrap release-foundation" role="group" aria-label="Deployment foundations">
            <span><GitBranch size={17} aria-hidden="true" /> GitHub source</span>
            <span><Box size={17} aria-hidden="true" /> Docker runtime</span>
            <span><Terminal size={17} aria-hidden="true" /> Streaming logs</span>
            <span><Activity size={17} aria-hidden="true" /> Deployment health</span>
          </div>
        </section>

        <section id="workflow" className="release-paper" aria-labelledby="workflow-heading">
          <div className="release-wrap release-workflow">
            <div>
              <p className="release-eyebrow">Deployment workflow</p>
              <h2 id="workflow-heading">Your code.<br />Your host.</h2>
              <p className="release-section-lede">CloudScale coordinates releases on your own Docker infrastructure. You choose the repository, branch, and environment.</p>
              <a className="release-paper-link" href={`${repository}#local-setup`}>Read the self-hosting guide <ArrowUpRight size={17} aria-hidden="true" /></a>
            </div>
            <ol className="release-steps">
              <li><span aria-hidden="true">01</span><div><h3>Choose what runs</h3><p>Set the repository and branch. Manage deployment environment variables in the project.</p></div></li>
              <li><span aria-hidden="true">02</span><div><h3>Choose when it ships</h3><p>Start a deployment manually or connect GitHub to deploy changes from the tracked branch.</p></div></li>
              <li><span aria-hidden="true">03</span><div><h3>Operate the workload</h3><p>Open a healthy deployment from the workspace and manage its lifecycle alongside its release logs.</p></div></li>
            </ol>
          </div>
        </section>

        <section id="capabilities" className="release-capabilities" aria-labelledby="capabilities-heading">
          <div className="release-wrap release-inspection">
            <div className="release-inspection-copy">
              <div>
                <p className="release-eyebrow">The workspace</p>
                <h2 id="capabilities-heading">Know what shipped.</h2>
              </div>
              <p className="release-section-lede">Go from the release record to the log line that explains it.</p>
            </div>
            <div className="release-capability-ledger">
              {capabilities.map(({ icon: Icon, title, description, href, destination }) => (
                <article key={title}>
                  <h3><Icon size={21} strokeWidth={1.65} aria-hidden="true" />{title}</h3>
                  <p>{description}</p>
                  <Link href={href} prefetch={false}>{destination}<ArrowUpRight size={17} aria-hidden="true" /></Link>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="release-finale">
          <div className="release-wrap">
            <h2>Ship your first service.</h2>
            <Link className="release-button" href="/auth/register">Create an account <ArrowRight size={20} aria-hidden="true" /></Link>
          </div>
        </section>
      </main>
      <footer className="release-footer">
        <div className="release-wrap">
          <Link href="/" aria-label="CloudScale home"><Wordmark /></Link>
          <p>Self-hosted GitHub and Docker deployments.</p>
          <a href={repository}><GitFork size={17} aria-hidden="true" /> View the repository <ArrowUpRight size={14} aria-hidden="true" /></a>
        </div>
      </footer>
    </div>
  );
}
