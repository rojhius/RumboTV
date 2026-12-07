<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## RumboTV architecture
- Keep public catalog pages in TanStack file routes and shared television UI in `src/components/rumbo`; this preserves SSR and a single navigation shell.
- Public catalog reads use publishable-key clients with RLS; admin actions verify `has_role` before any privileged work.
- Run imports through the authenticated managed `/api/public/catalog-sync` callback; new content stays in `import_queue` until reviewed.
- Store personal libraries in Lovable Cloud under a hashed random visitor capability; browser storage contains only the device capability, not persistent app data.
- Import HLS dynamically after mount, prefer hls.js in Chromium and native playback in Safari; never proxy or host source videos.
- Store uploaded subtitles in private Cloud storage and resolve temporary links only for published catalog rows.
- Keep catalog eligibility and subtitle conversion rules in `src/lib/catalog.ts` with focused tests in `src/test/catalog.test.ts`.
