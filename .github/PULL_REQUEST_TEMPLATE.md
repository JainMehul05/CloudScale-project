## Summary

Describe what changed and why.

## Area

- [ ] Frontend (`apps/web`)
- [ ] Worker (`apps/worker`)
- [ ] Database / Prisma migrations
- [ ] Infrastructure / Terraform (`infra/`)
- [ ] Documentation / Tests

## Verification

List the exact commands run and results:

- [ ] `npm exec --workspace=web -- tsc --noEmit`
- [ ] `npm run lint --workspace=web`
- [ ] `npm test`
- [ ] Relevant `Test-Phase4.ps1` / `test-living-public.cjs` / `terraform test` checks (if applicable)

## Safety & UI Checklist

- [ ] No secrets, `.env` files, or private artifacts included
- [ ] Protected 3D scene (`InfrastructureScene.tsx`, `infrastructure-renderer.ts`, `living-timeline.ts`) preserved or change justified
- [ ] Desktop & mobile layout verified for UI changes
