---
name: Lockfile registry URLs
description: Why a package install here can break the GitHub and Vercel deploys
---

After installing or updating a package, check package-lock.json: a new "resolved" URL on package-firewall.replit.internal must be replaced with the registry.npmjs.org address and matching integrity.

**Why:** external CI cannot reach that host, so npm ci fails (happened on 2026-12-28).

**How to apply:** older internal URLs on optional platform packages are silently skipped; required packages are what break the build.
