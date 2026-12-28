---
name: ODK public report privacy
description: What the signed-out ODK report may receive
---

The signed-out ODK report gets only anonymous coverage fields through a whitelisted database function; never grant anon reads on raw ODK records, and never store or show PINs. New public metrics must be added to that whitelist as non-identifying values.

**Why:** raw records holding PINs, national IDs and bank details were once readable with the public key; the user approved locking this down on 2026-12-28.

**How to apply:** also check that PIN filtering never drops the whole SECTION_ID_PIN group, because it links Update forms to people.
