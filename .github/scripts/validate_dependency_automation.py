#!/usr/bin/env python3
"""Validate local automation without credentials or repository code execution.

Dependabot schema snapshot: https://json.schemastore.org/dependabot-2.0.json
Retrieved 2026-12-13; SchemaStore schema source is Apache-2.0 licensed.
"""
import ast
import hashlib
import urllib.request
import json
from pathlib import Path

import jsonschema
from ruamel.yaml import YAML

ROOT = Path(__file__).resolve().parents[2]
yaml = YAML(typ="safe")
configs = [p for p in (ROOT / ".github").glob("dependabot.y*ml")]
if len(configs) != 1:
    raise SystemExit("Expected exactly one Dependabot configuration")
config = yaml.load(configs[0].read_text())
schema_url = "https://raw.githubusercontent.com/SchemaStore/schemastore/aa428f6a0d322aff9ec6828c15bf5d42bd37f60f/src/schemas/json/dependabot-2.0.json"
with urllib.request.urlopen(schema_url, timeout=30) as response:
    schema_bytes = response.read()
if hashlib.sha256(schema_bytes).hexdigest() != "891027089ecaeaf235ba78fa6ec255542a49465e6cb71ffb92606a2d9edbc1ea":
    raise SystemExit("Pinned Dependabot schema checksum mismatch")
schema = json.loads(schema_bytes)
jsonschema.validate(config, schema)
for path in (ROOT / ".github/scripts").rglob("*.py"):
    ast.parse(path.read_text(), filename=str(path))
for path in (ROOT / ".github/workflows").glob("*.y*ml"):
    if path.name not in {"consolidate-dependabot.yml", "dependency-automation-check.yml"}:
        continue
    yaml.load(path.read_text())
print("Dependabot schema, strict YAML and Python syntax passed")
