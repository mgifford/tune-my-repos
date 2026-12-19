# Contribution-policy fixtures

The JSON cases in this directory are original synthetic snippets for deterministic tests. They are not derived from a real project's policy and are not legal advice.

The `rfc_readme_excerpt` case is a short paraphrase of, and terminology reference to, the [OSS Red Flag Checker README](https://github.com/dbsystel/oss-red-flag-checker/blob/main/README.md). That project is licensed Apache-2.0, copyright DB Systel GmbH. Only the factual terminology needed to reproduce the known false-positive case is included; no implementation code is copied. The [upstream repository](https://github.com/dbsystel/oss-red-flag-checker) remains authoritative.

The cases exist to verify that:

- an explicit negation is not a requirement;
- an educational explanation is not a project policy;
- a quotation from another project is not attributed to this project;
- a DCO mention is not a sign-off requirement;
- `CISCO` and `MEXICO` do not match the whole word `DCO`;
- conflicting sources are surfaced for review;
- historical wording is not treated as current;
- an inherited contribution guide can be analyzed while retaining its source kind.
