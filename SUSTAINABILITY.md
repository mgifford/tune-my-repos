# SUSTAINABILITY.md

> Project policy for reducing avoidable compute, bandwidth, and energy use, and
> for keeping environmental claims tied to evidence.

This file informs [AGENTS.md](AGENTS.md) and day-to-day engineering decisions.
It is not a sustainability score and does not claim a total footprint.

## Scope

Applies to:

- the static pages and client-side JavaScript
- the analyzer, maintenance, and resource-accounting scripts
- GitHub Actions workflows and deployment
- third-party dependencies and external services
- AI-assisted development

## Ownership

- Sustainability owner: repository maintainer (@mgifford)
- Engineering owner: repository maintainer
- Review: when the site, workflows, or resource-accounting method changes, and
  at least annually. Last reviewed: 2026-12-11.

## What this project does

Verified from the repository:

- It is a static site served by GitHub Pages. There is no application server.
- The pages load only local CSS and JavaScript. There are no analytics, cookie
  banners, external fonts, tag managers, or third-party runtime scripts.
- Analysis runs in the viewer's browser against the GitHub REST API. Repeated
  work is cached in the viewer's browser.
- The maintenance and resource-accounting scripts are deterministic. They do
  not call an AI model at runtime.
- Resource measurement is optional. The application and tests work without
  Python or CodeCarbon.

Do not turn these statements into a claim that the project is "green" or
"carbon neutral"; they describe design choices, not measured totals.

## Principles

1. **Reuse before adding.** Prefer existing local code and browser APIs over a
   new dependency or external service. Justify every new dependency and keep a
   rollback path.
2. **Measure, do not infer.** Use the resource-accounting scripts for local
   process energy, GitHub Actions runtime, and GitHub API counts. Do not infer
   tokens or energy from text length, billing cost, or intuition.
3. **Keep AI out of measurement.** Do not add AI inference to measure,
   classify, aggregate, or explain resource consumption.
4. **Cache and avoid repeat work.** Use the existing browser caches,
   conditional requests, and scan-state checks instead of re-fetching unchanged
   data.
5. **Preserve correctness.** Do not trade a required test or verification step
   for a lower measurement. A partial measurement is not a total.
6. **Keep the default page light.** No autoplay, no decorative video, no
   blocking third-party assets, and no unnecessary client-side libraries.

## Measurement boundaries

These boundaries are separate and must not be added together or averaged:

| Boundary | What it covers | Where it is recorded |
|---|---|---|
| Local process energy | A command run on the maintainer's machine | Optional CodeCarbon measurement, local only |
| GitHub Actions runtime | Workflow and job duration | Workflow metadata and the resource ledger |
| GitHub API requests | Request counts from the inventory script | Resource events |
| Remote inference energy | Only when a model is actually called | Provider-reported usage; none at runtime today |

Missing data is reported as missing, not as zero. See
[docs/RESOURCE-METHODOLOGY.md](docs/RESOURCE-METHODOLOGY.md) for the method,
[docs/CODECARBON.md](docs/CODECARBON.md) for the measurement limits,
[docs/AI-RESOURCE-ACCOUNTING.md](docs/AI-RESOURCE-ACCOUNTING.md) for AI
accounting, and [docs/RESOURCE-PRIVACY.md](docs/RESOURCE-PRIVACY.md) for the
privacy rules.

## Change checklist

Before merging a change, ask:

- Is this change needed at all? What is the simplest implementation?
- Does it add a dependency, external script, font, or service? If so, why is it
  necessary, and what is the rollback path?
- Does it increase page weight, request count, GitHub API calls, or CI runtime?
- Does it add AI inference at runtime? If so, it needs explicit review and
  disclosure; the default is no.
- Are cached data, conditional requests, and scan state still used correctly?
- Are measurements and limitations recorded honestly?

## Known limitations

- The published site is unauthenticated, so large account scans can hit GitHub's
  rate limit. Caching reduces repeat work but does not eliminate API calls.
- Resource measurement is not continuous. Most changes have no measured energy
  or bandwidth number, and that absence is not zero.
- GitHub Actions runtime includes work done by GitHub, not only this repository's
  steps; treat it as a separate boundary.
- CodeCarbon is optional and may be unavailable or inaccurate on some platforms.
  See [docs/CODECARBON.md](docs/CODECARBON.md).
- There is no single sustainability score. Any future score needs a documented
  denominator and coverage before it is published.

## AI disclosure

**No AI is used at runtime.** The browser app and the resource-accounting
scripts are deterministic. AI-assisted development is documented in the
[README](README.md#ai-disclosure); any future AI-assisted change must say what
the model was used for and why.

## For AI agents

Before proposing a change, state whether its expected sustainability impact is
likely to improve, be neutral for, or regress page weight, request count, API
use, or CI runtime. Do not invent coefficients, totals, water use, or
embodied-carbon values. Do not add AI inference to a measurement path.

## References

- [Web Sustainability Guidelines](https://www.w3.org/TR/web-sustainability-guidelines/)
- [SUSTAINABILITY.md template](https://github.com/mgifford/SUSTAINABILITY.md)
- [AGENTS.md](AGENTS.md)
- [SECURITY.md](SECURITY.md)
