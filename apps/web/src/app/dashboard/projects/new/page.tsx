"use client";

export const dynamic = "force-dynamic";

import { useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Loader2, Plus, ArrowLeft, GitBranch, AlertCircle } from "lucide-react";
import { DashboardLayout } from "@/components/cloudscale/DashboardLayout";
import { Button } from "@/components/ui/button";
import { cn, componentStyles } from "@/lib/design-system";
import { useToast } from "@/components/cloudscale/ToastProvider";

const subscribeToHydration = () => () => {};

export default function NewProjectPage() {
  const router = useRouter();
  const { addToast } = useToast();
  const hydrated = useSyncExternalStore(subscribeToHydration, () => true, () => false);
  const [isLoading, setIsLoading] = useState(false);
  const [formData, setFormData] = useState({
    name: "",
    repository: "",
    branch: "main",
    framework: "Next.js",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});

  const validateForm = (): boolean => {
    const newErrors: Record<string, string> = {};

    if (!formData.repository.trim()) {
      newErrors.repository = "Repository is required";
    } else if (!/^[a-zA-Z0-9_-]+\/[a-zA-Z0-9_.-]+$/.test(formData.repository.trim())) {
      newErrors.repository = "Invalid format. Use 'owner/repo-name'";
    }

    if (!formData.name.trim()) {
      newErrors.name = "Project name is required";
    } else if (!/^[a-zA-Z0-9_-]+$/.test(formData.name.trim())) {
      newErrors.name = "Use only letters, numbers, hyphens, and underscores";
    }

    if (!formData.branch.trim()) {
      newErrors.branch = "Branch is required";
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!validateForm()) return;

    setIsLoading(true);

    try {
      const res = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: formData.name.trim(),
          githubRepo: "https://github.com/" + formData.repository.trim(),
          branch: formData.branch.trim(),
          framework: formData.framework,
        }),
      });

      if (!res.ok) {
        const errorData = await res.json();
        throw new Error(errorData.error || "Failed to create project");
      }

      const data = await res.json();
      addToast({ message: "Project created successfully", type: "success" });
      router.push(`/dashboard/projects/${data.id}`);
    } catch (error) {
      addToast({ message: error instanceof Error ? error.message : "Failed to create project", type: "error" });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <DashboardLayout
      title="New Project"
      description="Deploy a new application from your GitHub repository."
    >
      <div className="mx-auto max-w-2xl space-y-4">
        <Link href="/dashboard/projects" className="inline-flex min-h-11 items-center gap-2 text-sm text-zinc-300 hover:text-primary">
          <ArrowLeft className="size-4" aria-hidden="true" /> Back to projects
        </Link>
        <section aria-labelledby="project-source" className={cn(componentStyles.card.base, componentStyles.card.elevated, "space-y-6 p-4 sm:p-6")}>
          <div>
            <h2 id="project-source" className="text-2xl font-bold tracking-tight">Repository and build</h2>
            <p className="mt-1 text-sm text-zinc-400">Choose the source and branch for your first deployment.</p>
          </div>
          <form onSubmit={handleSubmit} className="space-y-6">
            {/* Repository */}
            <div>
              <label htmlFor="repository" className="block text-sm font-medium text-zinc-300 mb-1.5">
                GitHub Repository
              </label>
              <div className="relative">
                <GitBranch className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
                <input
                  id="repository"
                  type="text"
                  placeholder="owner/repository"
                  value={formData.repository}
                  aria-invalid={Boolean(errors.repository)}
                  aria-describedby={errors.repository ? "repository-hint repository-error" : "repository-hint"}
                  onChange={(e) => {
                    setFormData({ ...formData, repository: e.target.value });
                    if (errors.repository) setErrors({ ...errors, repository: "" });
                  }}
                  className={cn(
                    componentStyles.input.base,
                    "pl-9 pr-4",
                    errors.repository && "border-red-500"
                  )}
                />
              </div>
              {errors.repository && (
                <p id="repository-error" role="alert" className="mt-1.5 flex items-center gap-1.5 text-sm text-red-400">
                  <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
                  {errors.repository}
                </p>
              )}
              <p id="repository-hint" className="mt-1.5 text-xs text-zinc-500">
                Format: <code className="font-mono bg-white/5 px-1.5 py-0.5 rounded">owner/repo-name</code>
              </p>
            </div>

            {/* Project Name */}
            <div>
              <label htmlFor="name" className="block text-sm font-medium text-zinc-300 mb-1.5">
                Project Name
              </label>
              <input
                id="name"
                type="text"
                placeholder="my-awesome-app"
                value={formData.name}
                aria-invalid={Boolean(errors.name)}
                aria-describedby={errors.name ? "project-name-hint project-name-error" : "project-name-hint"}
                onChange={(e) => {
                  setFormData({ ...formData, name: e.target.value });
                  if (errors.name) setErrors({ ...errors, name: "" });
                }}
                className={cn(
                  componentStyles.input.base,
                  errors.name && "border-red-500"
                )}
              />
              {errors.name && (
                <p id="project-name-error" role="alert" className="mt-1.5 flex items-center gap-1.5 text-sm text-red-400">
                  <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
                  {errors.name}
                </p>
              )}
              <p id="project-name-hint" className="mt-1.5 text-xs text-zinc-500">
                Used for project identification and deployment URLs
              </p>
            </div>

            {/* Branch & Framework */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <label htmlFor="branch" className="block text-sm font-medium text-zinc-300 mb-1.5">
                  Branch
                </label>
                <input
                  id="branch"
                  type="text"
                  value={formData.branch}
                  aria-invalid={Boolean(errors.branch)}
                  aria-describedby={errors.branch ? "branch-error" : undefined}
                  onChange={(e) => {
                    setFormData({ ...formData, branch: e.target.value });
                    if (errors.branch) setErrors({ ...errors, branch: "" });
                  }}
                  className={cn(
                    componentStyles.input.base,
                    errors.branch && "border-red-500"
                  )}
                />
                {errors.branch && (
                  <p id="branch-error" role="alert" className="mt-1.5 flex items-center gap-1.5 text-sm text-red-400">
                    <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
                    {errors.branch}
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="framework" className="block text-sm font-medium text-zinc-300 mb-1.5">
                  Framework
                </label>
                <select
                  id="framework"
                  value={formData.framework}
                  onChange={(e) => setFormData({ ...formData, framework: e.target.value })}
                  className={componentStyles.input.base}
                >
                  <option value="Next.js">Next.js</option>
                  <option value="Node.js">Node.js</option>
                  <option value="React">React (Vite/CRA)</option>
                  <option value="Vue">Vue (Vite/Nuxt)</option>
                  <option value="Docker">Docker (Custom)</option>
                </select>
              </div>
            </div>

            {/* Actions */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-4">
              <p className="text-sm text-zinc-400">Creating the project queues its first Docker build.</p>
              <div className="ml-auto flex flex-wrap items-center gap-3">
              <Link
                href="/dashboard/projects"
                className={cn(
                  "inline-flex items-center gap-2 px-4 py-2.5 rounded-lg",
                  "text-zinc-300 hover:text-white transition-colors",
                  "border border-white/10 hover:bg-white/5"
                )}
              >
                <ArrowLeft className="w-4 h-4" />
                Cancel
              </Link>
              <Button
                type="submit"
                disabled={!hydrated || isLoading}
                className={cn(componentStyles.button.primary, "flex items-center gap-2")}
              >
                {isLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Creating Project...
                  </>
                ) : (
                  <>
                    <Plus className="w-4 h-4" />
                    Create Project
                  </>
                )}
              </Button>
              </div>
            </div>
          </form>
        </section>
      </div>
    </DashboardLayout>
  );
}
