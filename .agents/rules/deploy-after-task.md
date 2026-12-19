## Automatic GitHub Push & Vercel Production Deploy

After completing ANY task that modifies files in this repository (and after verifying `npm run audit:types`, `npm run audit:migrations`, `node scripts/verify-security.mjs`, and `npm run build` pass):

1. **Commit & Push to GitHub (`origin/main`)**:
   - Stage and commit all changes with a clear conventional commit message (`git add -A; git commit -m "<type>(<scope>): <summary>"`).
   - Push to `origin/main` (`git push origin main`).
2. **Verify GitHub Checks & Vercel (`production`)**:
   - Confirm all GitHub checks on the pushed commit SHA reach `success`: `CI / Typecheck, Security & Build`, `Supabase Preview`, and `Vercel`.
   - Confirm the resulting production deployment for project `elenorm` (`prj_WsOM9aYuU81wcVwmWqOyXDAU5GUK`, `team_PYhTWRsl517xFEzWIQPOV0ww`) via `vercel-plugin_vercel` (`list_deployments` matching the pushed commit SHA, or `create_deployment` / `npx vercel --prod` if Git auto-deploy did not trigger).
   - Wait until the production deployment reaches state `READY` (or report any build error immediately).
   - If Vercel authentication is missing, display `<plugin-card catalog-id="vercel-plugin"></plugin-card>` on its own line so the user can sign in.
3. **Report Deployment Details**:
   - Include the pushed Git commit SHA, GitHub check statuses (`CI`, `Supabase Preview`, `Vercel`), Vercel deployment ID, `READY` status, and deployment URL in the final response.
