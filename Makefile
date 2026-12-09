PY ?= .venv/bin/python
PIP ?= .venv/bin/pip

.PHONY: setup verify test test-upstream test-product bench clean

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
