import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { MobileReleaseNav } from "@/components/landing/MobileReleaseNav";
import { LivingInfrastructure } from "@/components/third/LivingInfrastructure";
import { ProductShowcase } from "@/components/third/ProductShowcase";
import { Wordmark } from "@/components/ui/Wordmark";
import "./living.css";

const repository = "https://github.com/JainMehul05/CloudScale-project";

export default function HomePage() {
  return <div className="living-site">
    <a className="skip-link" href="#main-content">Skip to main content</a>
    <header className="living-nav living-wrap">
      <Link href="/" aria-label="CloudScale home"><Wordmark /></Link>
      <nav aria-label="Main navigation">
        <a href="#connect">Lifecycle</a>
        <a href="#capabilities">Workspace</a>
        <a href={`${repository}#local-setup`}>Self-hosting <ArrowUpRight size={14} aria-hidden="true" /></a>
      </nav>
      <div className="living-nav-actions">
        <Link href="/auth/signin">Sign in <ArrowUpRight size={14} aria-hidden="true" /></Link>
        <MobileReleaseNav repository={repository} />
      </div>
    </header>

    <main id="main-content">
      <LivingInfrastructure />
      <section className="living-product" id="capabilities" aria-labelledby="workspace-heading">
        <div className="living-wrap">
          <div className="living-product-heading">
            <h2 id="workspace-heading">Operate from<br />the evidence.</h2>
            <p>The release record, runtime signals and local investigation stay connected in one workspace.</p>
          </div>
          <ProductShowcase />
        </div>
      </section>
      <section className="living-close" aria-labelledby="host-heading">
        <div className="living-wrap living-close-content">
          <h2 id="host-heading">Run the release.<br />Own the infrastructure.</h2>
          <div>
            <p>Self-host CloudScale, connect a GitHub repository, and take a service from its first build to an observed release.</p>
            <div className="living-close-actions">
              <Link href="/auth/register" className="living-button">Create an account <ArrowUpRight size={19} aria-hidden="true" /></Link>
              <a className="living-underlined" href={`${repository}#local-setup`}>Read the setup guide <ArrowUpRight size={15} aria-hidden="true" /></a>
            </div>
          </div>
        </div>
      </section>
    </main>
    <footer className="living-footer living-wrap">
      <Link href="/" aria-label="CloudScale home"><Wordmark /></Link>
      <a className="living-underlined" href={repository}>Source on GitHub <ArrowUpRight size={15} aria-hidden="true" /></a>
    </footer>
  </div>;
}
