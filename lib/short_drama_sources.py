"""Preserve user-provided story sources as project-local files."""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
from pathlib import Path


def save_sources(project_dir: Path, files: list[Path], text: str | None) -> list[str]:
    project = Path(project_dir).resolve(strict=True)
    destination = project / 'artifacts' / 'sources'
    if not destination.resolve().is_relative_to(project):
        raise ValueError('Source directory escapes project')
    destination.mkdir(parents=True, exist_ok=True)
    result = []

    def store(name: str, contents: bytes) -> None:
        name = Path(name).name
        if name in ('', '.', '..'):
            raise ValueError('Invalid source filename')
        original = destination / name
        target = original
        digest = hashlib.sha256(contents).hexdigest()
        counter = 0
        while target.exists() or target.is_symlink():
            if target.is_file() and target.resolve().is_relative_to(destination.resolve()) and target.read_bytes() == contents:
                result.append(target.relative_to(project).as_posix())
                return
            counter += 1
            suffix = f'-{digest[:12]}' + (f'-{counter}' if counter > 1 else '')
            target = original.with_name(original.stem + suffix + original.suffix)
        target.write_bytes(contents)
        result.append(target.relative_to(project).as_posix())

    for source in files:
        source = Path(source)
        store(source.name, source.read_bytes())
    if text is not None:
        store('故事原文.txt', text.encode('utf-8'))
    return result


def main() -> None:
    parser = argparse.ArgumentParser(description='保存短剧故事原文到项目目录')
    parser.add_argument('--project', required=True, type=Path)
    parser.add_argument('--file', action='append', default=[], type=Path)
    parser.add_argument('--text-stdin', action='store_true')
    args = parser.parse_args()
    text = sys.stdin.buffer.read().decode('utf-8') if args.text_stdin else None
    print(json.dumps(save_sources(args.project, args.file, text), ensure_ascii=False))


if __name__ == '__main__':
    main()
