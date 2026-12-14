"""How the suites open the browser (Phase 1g).

Every suite that opens a page launches Chromium through launch(), so that one switch shows the
window while the suites run:

    HOUSE_HEADED=1 npm test
    HOUSE_HEADED=1 python3 tests/test_harness.py

Without it the browser is headless, as before. The window is the ordinary Chromium of Playwright;
nothing else changes: the pages, the routes and the checks are the same.
"""
from __future__ import annotations

import os

HEADED = os.environ.get("HOUSE_HEADED", "").strip().lower() not in ("", "0", "false", "no", "off")


def launch(p, args=None, **kw):
    """p.chromium.launch(...) with the shared switch: the window is shown when HOUSE_HEADED=1."""
    return p.chromium.launch(args=list(args or []), headless=not HEADED, **kw)
