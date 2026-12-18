PY ?= .venv/bin/python
PIP ?= .venv/bin/pip

.PHONY: setup verify test test-upstream test-product bench clean e2e e2e-setup release-artifacts

setup:
	python3 -m venv .venv
	$(PIP) install --disable-pip-version-check -r requirements-dev.txt
	npm install --prefix packages/chart-core
	npm install --prefix apps/web

verify:
	$(PY) scripts/verify_import.py

test: verify
	$(PY) -m pytest tests upstream/shekar-saham/backend/tests
	cd packages/chart-core && npm test
	cd apps/web && npm test

test-upstream:
	$(PY) -m pytest upstream/shekar-saham/backend/tests

test-product:
	$(PY) -m pytest tests

bench:
	$(PY) scripts/bench_chart_api.py --samples 100 --out docs/benchmark/latency.json

clean:
	rm -rf .venv .pytest_cache
	find . -name __pycache__ -type d -prune -exec rm -rf {} +

# Independent real-browser + API acceptance suite (Agent 6). Builds apps/web,
# serves dist/ and chart_api (RADAR_DATA_DIR in a temp dir), runs Chromium.
# Exit status is the honest product status: failing checks are recorded in
# docs/qa/INDEPENDENT_ACCEPTANCE_REPORT.md, never skipped.
PLAYWRIGHT_BROWSERS_PATH ?= $(HOME)/.cache/ms-playwright
export PLAYWRIGHT_BROWSERS_PATH

e2e-setup:
	cd e2e && npm ci --no-audit --no-fund
	cd e2e && npx playwright install chromium

e2e:
	cd e2e && npx playwright test

# Release artifacts (Agent 7): web zip, Windows unpacked + portable when the host
# can build them, SHA256SUMS and release-manifest.json into dist-release/
# (gitignored). Unsigned, never published. See docs/release/RELEASE_PROCESS.md.
release-artifacts:
	node scripts/release/release-artifacts.mjs $(RELEASE_FLAGS)
