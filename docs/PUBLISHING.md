# Project site publication

The repository stays private during incubation. The static site is built and reviewable locally; publishing it is separate from building it or merging application code.

```sh
pnpm dev:site
pnpm build:site
```

The default base URL is `/modulelens/`. The site contains only bundled recorded fixture examples. No live backend or visitor repository access is included.

## GitHub Pages

GitHub documents private-repository Pages support for eligible paid plans. Ordinary Pages hosting can expose the site publicly even while the repository is private. Confirm the intended audience and account capability before enabling it.

The full owner sequence (security intake, history scan, release, visibility, Pages and post-publication smoke) is in [release readiness](RELEASE_READINESS.md#owner-operated-sequence). For the site alone, after reviewing it and choosing to publish:

1. Merge the implementation and Pages workflow into the desired default branch.
2. Enable GitHub Pages with GitHub Actions as its publishing source, if the plan supports this private repository.
3. Run the manual Pages workflow and explicitly set its publication input to true.
4. Inspect the deployment result before sharing the URL.

The workflow has no push or pull-request publication trigger. Its default manual input does not publish. It builds only `apps/site`; it does not upload project files, the Rust server, or local session data.

References: [GitHub Pages overview](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages) and [custom workflows](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages).
