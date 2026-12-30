# Security Policy

## Supported Versions

Security fixes are applied to the latest `master` and the most recent release line of Team Flow Cockpit. Older versions may not receive fixes until they are updated.

## Reporting a Vulnerability

Please report vulnerabilities **privately** using [GitHub Security Advisories](https://github.com/athosroque/team-flow-cockpit/security/advisories/new). Do not open a public issue or pull request for a security problem.

Please include:

- A description of the issue and its potential impact.
- Steps to reproduce or a proof of concept using fictional data.
- Affected plugin version and OS (Windows, macOS, or Linux).
- Any suggested mitigation.

## What to Expect

- We aim to acknowledge reports within a few days.
- We will investigate, keep you updated, and coordinate a fix and disclosure timeline with you.
- Credit is given in the release notes unless you prefer to remain anonymous.

## Scope

In scope: the Team Flow Cockpit plugin (`orca-plugin.json`, `src/`, `templates/`, `site/`, and helper scripts), including permission handling, subprocess execution, panel CSP, paired-server opt-in, and privacy guarantees.

Out of scope: vulnerabilities in Orca itself or third-party dependencies (report those to their respective maintainers), and issues requiring access to a machine or data the attacker does not already control.

## Safe Harbor

We support good-faith security research that avoids privacy violations, data destruction, and disruption of other users. Use fictional or sanitized data in reports.
