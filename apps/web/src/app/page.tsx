import Link from "next/link";
import { ArrowDown, ArrowRight, ArrowUpRight, Cpu, GitFork, ShieldCheck } from "lucide-react";
import { MobileReleaseNav } from "@/components/landing/MobileReleaseNav";
import { ReleaseAtlas } from "@/components/third/ReleaseAtlas";
import { ProductShowcase } from "@/components/third/ProductShowcase";
import { lifecycle } from "@/components/third/lifecycle";
import { Wordmark } from "@/components/ui/Wordmark";

const repository = "https://github.com/JainMehul05/CloudScale-project";

export default function HomePage() {
  return (
    <div className="atlas-site">
      <a className="skip-link" href="#main-content">Skip to main content</a>
      <header className="atlas-nav atlas-wrap">
        <Link href="/" aria-label="CloudScale home"><Wordmark /></Link>
        <nav aria-label="Main navigation"><a href="#workflow">Workflow</a><a href="#capabilities">Workspace</a><a href={repository}>GitHub <ArrowUpRight size={13} aria-hidden="true" /></a></nav>
        <div className="atlas-nav-actions">
          <Link href="/auth/signin">Sign in</Link>
          <Link className="atlas-button atlas-button-small" href="/auth/register">Get started <ArrowRight size={16} aria-hidden="true" /></Link>
          <MobileReleaseNav repository={repository} />
        </div>
      </header>

      <main id="main-content">
        <section className="atlas-hero" aria-labelledby="atlas-title">
          <div className="atlas-hero-copy atlas-wrap">
            <h1 id="atlas-title">Deploy on<br /> <em>your terms.</em></h1>
            <p>Ship GitHub repositories as Docker workloads, track every release, and investigate failures with a local AI Copilot.</p>
            <div className="atlas-hero-actions">
              <Link href="/auth/register" className="atlas-button">Deploy a project <ArrowUpRight size={18} aria-hidden="true" /></Link>
              <a href="#atlas" className="atlas-link">Explore the release <ArrowDown size={16} aria-hidden="true" /></a>
            </div>
          </div>
          <ReleaseAtlas />
        </section>

        <section className="atlas-workflow" id="workflow" aria-labelledby="workflow-heading">
          <div className="atlas-wrap atlas-workflow-grid">
            <div className="atlas-workflow-intro">
              <h2 id="workflow-heading">Follow the<br /> whole release.</h2>
              <p>From the commit you chose to the workload that passed its health check. Each step leaves evidence you can act on.</p>
              <a href={`${repository}#local-setup`} className="atlas-link">Read the self-hosting guide <ArrowUpRight size={16} aria-hidden="true" /></a>
            </div>
            <ol className="atlas-workflow-list">
              {lifecycle.map(({ name, title, body }, index) => <li key={name}>
                <span className="atlas-workflow-count" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
                <div><h3>{name} <span>{title}</span></h3><p>{body}</p></div>
              </li>)}
            </ol>
          </div>
        </section>

        <section className="atlas-workspace atlas-wrap" id="capabilities" aria-labelledby="workspace-heading">
          <h2 id="workspace-heading">From signal<br /> to decision.</h2>
          <ProductShowcase />
        </section>

        <section className="atlas-assurance" aria-labelledby="assurance-heading">
          <div className="atlas-wrap atlas-assurance-grid">
            <h2 id="assurance-heading">Your infrastructure.<br /> Your decisions.</h2>
            <div>
              <p><Cpu size={23} aria-hidden="true" /><span><strong>Run CloudScale on your own host.</strong> Operate Docker workloads behind a workspace that separates project access and deployment evidence by account.</span></p>
              <p><ShieldCheck size={23} aria-hidden="true" /><span><strong>Keep diagnosis and approval close to the release.</strong> The optional Copilot runs on an operator-configured Ollama instance. Eligible rebuilds require an explicit approval.</span></p>
            </div>
          </div>
        </section>

        <section className="atlas-close atlas-wrap">
          <h2>Ship your first<br /> service.</h2>
          <Link className="atlas-button" href="/auth/register">Create an account <ArrowUpRight size={19} aria-hidden="true" /></Link>
        </section>
      </main>
      <footer className="atlas-footer atlas-wrap">
        <Link href="/" aria-label="CloudScale home"><Wordmark /></Link>
        <a className="atlas-link" href={repository}><GitFork size={16} aria-hidden="true" /> Source repository <ArrowUpRight size={14} aria-hidden="true" /></a>
      </footer>
    </div>
  );
}
