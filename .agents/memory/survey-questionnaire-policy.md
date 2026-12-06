---
name: Survey questionnaire export policy
description: User-confirmed scope for the blank full-form PDF and print preview
---

The questionnaire export is a blank, read-only document for reviewing the whole
saved form, not a screenshot of the builder, respondent report or interactive PDF.
Include every question and configured choice, including conditional questions,
and preserve the provided English/Arabic content.

**Why:** The user explicitly confirmed a professional full questionnaire like
an ODK form opened in the browser, with no questions or options hidden.

**How to apply:** Do not filter the exported form by builder search or respondent
skip-logic visibility. Explain conditions instead. Include repeat-group templates
and all table choices, preserve the existing Print control, and distinguish saved
content from unsaved builder edits. Treat filled-response exports as a separate
feature rather than changing this blank questionnaire's meaning.
