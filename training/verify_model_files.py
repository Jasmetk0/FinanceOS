"""Read-only local byte identity check. No ML dependencies or model loading."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import sys
from finetune import hash_regular_file, local_model_info

SCHEMA = "financeos-model-file-check-v1"
MAX_REPORT = 512 * 1024


def digest(value):
    return isinstance(value, str) and re.fullmatch(r"[a-f0-9]{64}", value) is not None


def verify_model_files(model, adapter):
    # Explicit trusted local directories only; never resolve names from a report.
    directory = Path(adapter).resolve(strict=True)
    if not directory.is_dir() or directory == Path(model).resolve(strict=True):
        raise ValueError("Expected separate adapter directory")
    report_path = directory / "financeos-run.json"
    if not report_path.is_file():
        raise ValueError("Missing completion report")
    with report_path.open("rb") as stream:
        data = stream.read(MAX_REPORT + 1)
    if not data or len(data) > MAX_REPORT:
        raise ValueError("Invalid report size")
    report = json.loads(data.decode("utf-8"))
    if not isinstance(report, dict) or report.get("schema") != "financeos-lora-run-v1" or report.get("runKind") != "reviewed-corpus" or report.get("syntheticOnly") is not True:
        raise ValueError("Expected reviewed corpus report, not smoke")
    if not digest(report.get("adapterSha256")):
        raise ValueError("Invalid adapter digest")
    expected = report.get("baseFiles")
    if not isinstance(expected, list) or not 1 <= len(expected) <= 128:
        raise ValueError("Missing base file identities")
    names = set()
    for item in expected:
        if not isinstance(item, dict) or set(item) != {"name", "sha256"} or not isinstance(item["name"], str) or not re.fullmatch(r"[A-Za-z0-9_.-]{1,255}", item["name"]) or item["name"] in (".", "..") or item["name"] in names or not digest(item["sha256"]):
            raise ValueError("Invalid base file identity")
        names.add(item["name"])
    has_config = "adapterConfigSha256" in report
    if has_config and not digest(report["adapterConfigSha256"]):
        raise ValueError("Invalid adapter config digest")
    _, config, observed = local_model_info(model)
    if config["model_type"] != report.get("baseModelType") or sorted(expected, key=lambda x: x["name"]) != sorted(observed, key=lambda x: x["name"]):
        raise ValueError("Base files do not match")
    weights = hash_regular_file(directory / "adapter_model.safetensors")
    configuration = hash_regular_file(directory / "adapter_config.json")
    if weights != report["adapterSha256"] or (has_config and configuration != report["adapterConfigSha256"]):
        raise ValueError("Adapter files do not match")
    # Detect an observed report replacement during the potentially long scan.
    if hash_regular_file(report_path) != hashlib.sha256(data).hexdigest():
        raise ValueError("Report changed during scan")
    return {"schema": SCHEMA, "trainingReport": report,
            "observedBaseFiles": observed, "observedAdapterSha256": weights,
            "observedAdapterConfigSha256": configuration,
            "configMatch": "matched" if has_config else "legacy-unbound",
            "modelLoaded": False, "deployable": False}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", required=True)
    parser.add_argument("--adapter", required=True)
    args = parser.parse_args(argv)
    try:
        result = verify_model_files(args.model, args.adapter)
        print(json.dumps(result, ensure_ascii=False, allow_nan=False))
        return 0
    except (ValueError, OSError, TypeError, KeyError) as exc:
        print("Model file check failed: " + type(exc).__name__ + ". Check local files and report.", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
