#!/usr/bin/env python3
"""Fail if a tracked file looks like it holds a real credential."""
import re
import subprocess
import sys

PATTERNS = {
    "AWS access key": r"AKIA[0-9A-Z]{16}",
    "private key": r"-----BEGIN [A-Z ]*PRIVATE KEY-----",
    "GitHub token": r"gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{50,}",
    "API key": r"\bsk-[A-Za-z0-9_-]{32,}|\bsk_live_[A-Za-z0-9]{16,}|\bAIza[0-9A-Za-z_-]{35}",
    "Slack token": r"xox[abposr]-[A-Za-z0-9-]{20,}",
    "webhook secret": r"\bwhsec_[A-Za-z0-9]{24,}",
}


def find(text):
    return [name for name, rx in PATTERNS.items() if re.search(rx, text)]


if __name__ == "__main__":
    assert find("AKIA" + "A" * 16) and not find("whsec-test")
    bad = 0
    for path in subprocess.check_output(["git", "ls-files", "-z"], text=True).split("\0"):
        if not path:
            continue
        try:
            with open(path, encoding="utf-8") as f:
                hits = find(f.read())
        except (UnicodeDecodeError, FileNotFoundError, IsADirectoryError):
            continue
        for h in hits:
            print(f"{path}: looks like a {h}")
            bad += 1
    print(f"secret scan: {bad} finding(s)")
    sys.exit(1 if bad else 0)
