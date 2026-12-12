# Contributing to `mgifford/tune-my-repos`

Welcome! Thank you for your interest in contributing to **`mgifford/tune-my-repos`**. We are glad you are here and appreciate every contribution—whether you are writing code, refining repository analysis and tuning logic, improving accessibility, adding test cases, reporting bugs, suggesting features, or improving documentation.

Inspired by [The Good Docs Project](https://gitlab.com/tgdp/templates/-/blob/main/CONTRIBUTING.md), this guide explains how to get started and collaborate effectively in this repository.

## Welcoming Contributors with Disabilities

Contributors with disabilities—including blind, low-vision, Deaf, hard-of-hearing, neurodivergent, speech-disabled, and mobility- or dexterity-disabled contributors—are essential and deeply valued members of this community. Tools that help maintainers monitor, tune, and care for open-source repositories across large portfolios should be accessible to everyone who builds or uses them.

* **Work in the Way That Fits You Best:** Use whatever editor, terminal, browser, GitHub workflow, and assistive technology works best for you, including screen readers (such as NVDA, JAWS, VoiceOver, Orca, or TalkBack), browser zoom or magnification, high-contrast or custom color themes, captioning/interpretation setups, voice input, switch controls, or keyboard-only navigation. You never have to disclose a disability to participate or ask for support.
* **Center Real-World Access in Repository Tuning:** When defining or updating repository health, governance, documentation, or accessibility checks, keep in mind how real contributors and users with disabilities experience repositories, issue queues, pull requests, and web interfaces.
* **Tell Us About Any Barriers:** If any instructions, commands, interfaces, or workflows in this repository create a barrier for you, please open an issue or reach out so we can fix it.

## Table of Contents

1. [How to Set Up the Development Environment](#how-to-set-up-the-development-environment)
2. [Coding Standards and Style Guidelines](#coding-standards-and-style-guidelines)
3. [How to Report Bugs and Request Features](#how-to-report-bugs-and-request-features)
4. [How to Submit Changes (Pull Request Process)](#how-to-submit-changes-pull-request-process)
5. [Testing Requirements](#testing-requirements)
6. [Code Review Process](#code-review-process)
7. [Community Guidelines and Communication Channels](#community-guidelines-and-communication-channels)

## How to Set Up the Development Environment

### Prerequisites

* A [GitHub](https://github.com/) account.
* [Git](https://git-scm.com/) installed locally.
* The runtime and package tools used by the repository (such as **Node.js** / **npm** or **Python 3**—check `package.json`, `requirements.txt`, `pyproject.toml`, or `README.md` in the repository).
* A modern web browser (if the project includes a web UI, dashboard, or static site) for testing rendering, layout, and interactive controls.
* Optional: A GitHub personal access token or authentication setup if you plan to test live GitHub API queries or higher rate limits locally (without committing tokens or private data).
* Any assistive technologies, display settings, or input tools you use in your daily workflow.

### Setup Steps

1. **Fork the repository** on GitHub from `https://github.com/mgifford/tune-my-repos`.

2. **Clone your fork** and add `upstream` so you can stay in sync with the main repository:

   ```bash
   git clone https://github.com/<your-username>/tune-my-repos.git
   cd tune-my-repos
   git remote add upstream https://github.com/mgifford/tune-my-repos.git
   git fetch upstream
   ```

3. **Create a branch** for your change from `main` (or the repository's default branch):

   ```bash
   git checkout -b feature/your-change-name
   ```

4. **Install dependencies and inspect project scripts:** Check `README.md` and repository configuration files (`package.json`, `requirements.txt`, `Makefile`, workflows, or source folders) to install required dependencies and see how the app, CLI, or analysis scripts run locally.

## Coding Standards and Style Guidelines

### Code Quality, Data Handling, and Repository Signals

* **Keep Analysis and Tuning Logic Transparent:** Make heuristics, scoring, filtering (such as excluding forks or forcing refreshes), and repository checks clear, deterministic where expected, and easy to explain to maintainers.
* **Respect Privacy and Rate Limits:** Never commit personal access tokens, secrets, or sensitive private metadata. Handle GitHub API responses, rate limits, network errors, and missing/archived repository fields gracefully without crashing the workflow.
* **Write Clean, Modular Code:** Match existing project conventions, naming, and formatting. Break complex parsing, API aggregation, or UI rendering logic into small, well-documented functions.

### Accessibility and Documentation Standards

* **Build Accessible Interfaces and Outputs:** If you modify HTML, CSS, JavaScript UI components, or generated reports, use semantic elements and accessible labels, support keyboard-only navigation and visible focus indicators, avoid relying on color alone to convey status, maintain readable contrast and zoom/reflow behavior, and respect user motion preferences (`prefers-reduced-motion`).
* **Keep Markdown Clear and Accessible:** Use logical heading hierarchy, concise wording, descriptive link text (avoiding vague phrases like "click here"), and fenced code blocks with language tags. Review any AI-assisted contributions carefully for accuracy, clarity, and inclusive language.

## How to Report Bugs and Request Features

### Before You Open an Issue

* **Search existing issues** and check `README.md` and repository docs to see if the bug or enhancement has already been reported.
* **Use an issue template** if one is available in `.github/ISSUE_TEMPLATE/`.

### Reporting a Bug

Include:

* **Clear, specific title:** Briefly summarize the issue (for example, inaccurate repo analysis on a single repository, fork filter not excluding forked repos, API rate-limit error, broken control/form, or keyboard/screen-reader issue).
* **Reproduction steps:** Provide the exact steps, inputs/options used (such as a sample repository name, filter settings, or refresh option), and what you expected versus what happened.
* **Environment details:** Mention your OS, browser or runtime versions, display/zoom settings, and any assistive technologies used. Do not include tokens, credentials, or private data in public issues.

### Requesting a Feature or Enhancement

Include:

* **Who benefits and why:** Explain the maintainer or contributor need and the problem the enhancement solves.
* **Expected behavior:** Describe how the feature, check, filter, or output should work, including edge cases and optional/configurable behavior.
* **Accessibility and inclusion considerations:** Share how the proposed change affects keyboard/screen-reader usability, visual clarity, and inclusive repository practices.

## How to Submit Changes (Pull Request Process)

1. **Keep changes focused:** Scope each pull request to a single feature, fix, test addition, or documentation update.
2. **Write clear commit messages:** Use concise, descriptive commit messages that explain what changed and why.
3. **Sync with `upstream/main`:** Rebase or merge recent upstream changes before opening or finalizing your PR:

   ```bash
   git fetch upstream
   git rebase upstream/main
   ```

4. **Open a Pull Request** against `mgifford/tune-my-repos`:
   * Describe **what** changed, **why** the change is needed, and any edge cases, assumptions, or limitations.
   * Reference related issues (for example, `Closes #12` or `Related to #7`).
   * Summarize the tests and manual/accessibility checks you ran.
   * Respond constructively to review feedback and push follow-up commits to your branch.

## Testing Requirements

Before marking a pull request ready for review, please verify your changes:

* **Run automated tests and linters:** Execute any unit tests, integration tests, linters, or CI checks configured in the repository.
* **Add tests for new or modified behavior:** Add tests or fixtures covering new repository checks, edge cases (such as empty/archived repos, forks, or missing metadata), and bug fixes.
* **Test UI and accessibility where applicable:** If your changes affect a web interface, form controls, or visual output, test keyboard navigation, focus visibility, zoom/reflow (such as 100% and 200%), color contrast, and screen-reader behavior (such as NVDA, JAWS, VoiceOver, or Orca).

## Code Review Process

Code reviews in `mgifford/tune-my-repos` aim to be collaborative, constructive, and clear.

* **What reviewers check:** Functional accuracy, edge-case and error handling, API/data safety, accessibility and usability, test coverage, code clarity, and documentation accuracy.
* **Timelines:** Because reviews happen alongside other commitments, turnaround times may vary. Feel free to leave a polite follow-up comment if your PR has been waiting for review.
* **Merging:** Once review feedback is addressed, checks pass, and reviewers approve, a maintainer will merge the pull request.

## Community Guidelines and Communication Channels

* **Code of Conduct:** All participants must help keep `mgifford/tune-my-repos` welcoming, inclusive, and free from harassment, discrimination, or ableism. Please follow the repository's Code of Conduct (based on the [Contributor Covenant](https://www.contributor-covenant.org/)) in all project spaces and when representing the project.
* **Where to Connect:**
  * **GitHub Issues:** Best for reporting bugs, requesting features, raising accessibility barriers, and discussing ideas or roadmap items.
  * **GitHub Pull Requests:** Best for submitting code, test, and documentation changes and discussing specific implementation details.
  * **Repository Docs:** Check `README.md` and other files in `mgifford/tune-my-repos` for project overview, usage notes, and current guidance.

Thank you again for contributing to `mgifford/tune-my-repos`!