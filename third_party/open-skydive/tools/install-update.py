#!/usr/bin/python3 -I
"""Install only the current official Open Skydive DEB after desktop authorization."""
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile
from urllib.request import urlopen

MANIFEST = "https://github.com/Valen-Team/open-skydive/releases/latest/download/latest.json"


def installed_version():
    status = subprocess.check_output([
        "/usr/bin/dpkg-query", "-W", "--showformat=${Status} ${Version}", "open-skydive"
    ], text=True)
    if not status.startswith("install ok installed "):
        raise ValueError("Open Skydive is not installed or is on hold")
    return status.split()[-1]


def install(version, digest, stream):
    if not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", version):
        raise ValueError("Invalid version")
    # Never trust a digest supplied by the unprivileged desktop alone.
    with urlopen(MANIFEST, timeout=20) as response:
        if not response.geturl().startswith("https://"):
            raise ValueError("Expected an HTTPS manifest")
        release = json.loads(response.read(1024 * 1024))
    asset = release["assets"]["linux-x64-deb"]
    name = f"open-skydive_{version}_amd64.deb"
    if release["version"] != version or asset["name"] != name or asset["sha256"] != digest:
        raise ValueError("The approved release has changed")
    with tempfile.TemporaryDirectory(prefix="open-skydive-") as directory:
        package = Path(directory) / name
        sha = hashlib.sha256()
        with package.open("xb") as out:
            while chunk := stream.read(1024 * 1024):
                if out.tell() + len(chunk) > 600 * 1024 * 1024:
                    raise ValueError("Package too large")
                sha.update(chunk)
                out.write(chunk)
        if sha.hexdigest() != digest:
            raise ValueError("Package checksum mismatch")
        for key, value in (("Package", "open-skydive"), ("Architecture", "amd64"), ("Version", version)):
            if subprocess.check_output(["/usr/bin/dpkg-deb", "-f", package, key], text=True).strip() != value:
                raise ValueError(f"Unexpected DEB {key}")
        subprocess.run(["/usr/bin/dpkg", "--compare-versions", installed_version(), "lt", version], check=True)
        subprocess.run([
            "/usr/bin/apt-get", "--no-remove", "--no-install-recommends", "-y", "install", package
        ], check=True, stdin=subprocess.DEVNULL)
        if installed_version() != version:
            raise ValueError("Upgrade did not complete")


if __name__ == "__main__":
    install(sys.argv[1], sys.argv[2], sys.stdin.buffer)
