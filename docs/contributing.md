# Contributing

This page tells you how to change WebKrnl. Read [`getting-started.md`](getting-started.md) first if you do not know the project.

## Set up

1. Install Node 24 and pnpm 11.
2. Run `pnpm install` at the root of the repository.
3. Run `pnpm check`. It runs the type-check, lint, format check, the docs check, the examples check, the type check of the scaffolder templates and the tests.

Browser tests need Playwright browsers. Run `pnpm check:browsers` to see which browsers launch on your machine. Run a subset with `BROWSERS=chrome,edge pnpm test:browser`.

## Branches and pull requests

| Branch      | It has                                                | A push to it                                             |
| ----------- | ----------------------------------------------------- | -------------------------------------------------------- |
| `staging`   | The work for the next release                         | Runs CI, and makes a [canary build](CANARY.md)           |
| `main`      | The last release                                      | Runs CI, publishes a new version, and publishes the site |
| `docs/main` | Changes of documents for the version that is out      | Checks the documents, and publishes the site             |
| `fixes/**`  | A correction for the version that is out, from `main` | Runs CI                                                  |

- Open a pull request into `staging`. CI runs on each pull request.
- A correction that cannot wait for the next release goes into `main`. After it, merge `main` into `staging`.
- A change of documents for the version that is out goes into `docs/main`. Merge `docs/main` into `staging` before the next release.
- `.github/CODEOWNERS` sets the reviewers.
- Dependabot opens weekly pull requests for dependencies. It groups the test tooling and the TypeScript tooling.

## Commit messages

Use the form `type(scope): subject`. Examples from the history:

```text
feat(transport): suspend and resume a Realtime connection
fix(state): keep the entries of another user after a sign-out
chore(release): 0.1.0
docs(core): short sentences in the comments
```

Write the message in ASD-STE100 Simplified Technical English. Put the reason for the change in the body.

## Before you write code

Open an issue first for a change of the public API. The templates are in `.github/ISSUE_TEMPLATE` (`bug_report`, `chore` and `proposal`). A proposal says what a user of the package will write, and why the present API is not sufficient.

## Code conventions

- A module is a folder with an `index.ts`. Its files are `<module>.types.ts`, `<module>.const.ts`, `<module>.utils.ts`, `<module>.schema.ts`, `<module>.error.ts` and `<module>.ts`. Create only the files that the module needs.
- An interface starts with `I`. A type alias or a generic parameter starts with `T`.
- A public type has optional keys. A private type can have optional values.
- A type that is not only cosmetic has a constructor and a validator.
- A string that has a meaning gets a name in `*.const.ts`.
- Use named exports in `index.ts`. Do not use `export *`.
- I/O goes in `<module>.io.ts`. A module makes no value at load time that is not a constant.
- All code throws. Use an error class from `<module>.error.ts`, and name it in `@throws`.

`pnpm lint` and `pnpm check:structure` check most of these rules.

## Documentation

- Every file starts with a `@fileoverview` block. Every declaration has a TSDoc block with `@summary` and `@description`. Every public member has its own block. `pnpm check:docs` finds the members that do not follow this rule.
- Each `src` folder that is the root of a package or a module has an `EXAMPLES.md`. The format is in [`EXAMPLES-FORMAT.md`](EXAMPLES-FORMAT.md). `pnpm check:examples` runs the examples.
- Write all prose in ASD-STE100 Simplified Technical English: documentation, READMEs, TSDoc, commit messages and error messages.
- Add one line to [`../CHANGELOG.md`](../CHANGELOG.md) for each change that a user sees, in the part `Unreleased`. Use no more than 25 words. The release uses this part as its text.

## The documentation site

[tsdocurator](https://github.com/tsdocurator/tsdocurator) makes the site from the source, the TSDoc blocks and the Markdown files. `tsdocurator.config.yaml` configures it. The site goes to `docs-site/tsdocurator/`, which is not committed. The public site is <https://webkrnl.mathaid.dev>, and [`tools/docs-site`](../tools/docs-site/README.md) says how it works.

```bash
pnpm docs:lint                              # finds comments and links that are wrong
pnpm docs:site                              # the working tree, into the channel canary
pnpm docs:releases                          # the releases of the config that have no docs yet
pnpm docs:releases 0.1.0                    # one release, also when it has docs
pnpm exec tsdocurator releases              # the list of the releases. It writes nothing.
pnpm exec tsdocurator serve docs-site/tsdocurator
```

- `docs:site` always uses the channel `canary`. The packages keep the version of the last release until the next one. So a build without a channel puts new code in the folder of that release.
- A prerelease gets no docs by default. Add it to `releases.list` in the config, with its git tag.
- `releases.registry` in the config names npm, because GitHub Packages answers only with a token.

## Release

Only a maintainer publishes. All packages have one version, and a release publishes all of them to npm, JSR and GitHub Packages.

1. On `staging`, set the version. This changes each `package.json`, the note in each README, and the heading `Unreleased` in the changelog:

   ```bash
   pnpm release:version 0.1.0
   ```

2. Commit the change, and push it. CI must pass.
3. Look at the plan. This is a dry run, and it changes nothing:

   ```bash
   gh workflow run release.yml
   ```

4. Start the release:

   ```bash
   gh workflow run release.yml -f dry-run=false
   ```

The workflow does these steps. A step that fails stops the ones after it:

```text
  plan --> CI on the end of staging --> merge staging into main --+--> GitHub Packages --+
                                                                  +--> npm --------------+--> tag v0.1.0 and the GitHub release --> the site
                                                                  +--> JSR --------------+
```

- You can also merge a pull request from `staging` into `main`. The push starts the same workflow.
- A push to `main` with no new version publishes no package. It runs CI, and publishes the site.
- A registry that failed: correct the problem, and run the failed jobs again. A publish skips the versions that are there.
- `scripts/release-plan.ts` decides what a run does, and `scripts/publish.ts` publishes. No token is in the repository.

These checks run on your computer, and publish nothing:

```bash
pnpm build
pnpm release:check                          # one version, the publish fields, the content of each package
pnpm check:outside                          # installs the packages in another folder, and uses them
pnpm check:jsr                              # publishes to a small JSR on your computer. It needs Deno
```
