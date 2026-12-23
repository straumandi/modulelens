# Project site publication

The site is published at <https://straumandi.github.io/modulelens/>. It is built and reviewable locally; publishing an update is separate from building it or merging application code.

```sh
pnpm dev:site
pnpm build:site
```

The default base URL is `/modulelens/`. The site contains only bundled recorded fixture examples. No live backend or visitor repository access is included.

## GitHub Pages

GitHub Pages uses GitHub Actions as its publishing source. To publish an update:

1. Merge the reviewed site change into `main`.
2. Run the manual Pages workflow on `main` and explicitly set its publication input to true.
3. Inspect the deployment result and the live site.

The first publication is recorded in [release readiness](RELEASE_READINESS.md#launch-record---010).

The workflow has no push or pull-request publication trigger. Its default manual input does not publish. It builds only `apps/site`; it does not upload project files, the Rust server, or local session data.

References: [GitHub Pages overview](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages) and [custom workflows](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages).
