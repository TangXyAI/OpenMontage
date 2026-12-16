import hashlib
import json
from pathlib import Path

import pytest

from lib.rejected_assets import archive_rejected, resolve_rejected_history


def setup_asset(root, content=b'image bytes', status='rejected', approved=False):
    source = 'assets/images/scenes/S01/study/location.png'
    path = root / source
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(content)
    digest = hashlib.sha256(content).hexdigest()
    evidence = root / 'artifacts/reviews/rejection.json'
    evidence.parent.mkdir(parents=True, exist_ok=True)
    evidence.write_text(json.dumps({'status': status, 'user_approved': approved, 'image_path': source, 'image_sha256': digest}))
    return source, digest, evidence.relative_to(root).as_posix()


def archive(root, source, digest, evidence):
    return archive_rejected(root, source, digest, 'images/scenes', 'S01', evidence)


def test_archive_and_resolve_history(tmp_path):
    source, digest, evidence = setup_asset(tmp_path)
    record = archive(tmp_path, source, digest, evidence)
    assert not (tmp_path / source).exists()
    assert (tmp_path / record['archived_path']).read_bytes() == b'image bytes'
    assert record['status'] == 'rejected'
    assert json.loads((tmp_path / 'rejected/index.json').read_text())['entries'] == [record]
    assert resolve_rejected_history(tmp_path, source, digest) == tmp_path / record['archived_path']


@pytest.mark.parametrize('status,approved', [('approved', True), ('awaiting_user_review', False), ('rejected', True)])
def test_only_explicit_rejection_is_allowed(tmp_path, status, approved):
    source, digest, evidence = setup_asset(tmp_path, status=status, approved=approved)
    with pytest.raises(ValueError):
        archive(tmp_path, source, digest, evidence)
    assert (tmp_path / source).exists()


def test_invalid_evidence_digest_and_escape_are_rejected(tmp_path):
    source, digest, evidence = setup_asset(tmp_path)
    for src, h, ev in [(source, '0'*64, evidence), ('../outside.png', digest, evidence), (source, digest, 'missing.json')]:
        with pytest.raises((ValueError, FileNotFoundError)):
            archive(tmp_path, src, h, ev)
    assert (tmp_path / source).exists()


def test_symlink_escape_rejected(tmp_path):
    source, digest, evidence = setup_asset(tmp_path)
    outside = tmp_path.parent / (tmp_path.name + '-outside')
    outside.write_bytes(b'image bytes')
    (tmp_path / source).unlink()
    (tmp_path / source).symlink_to(outside)
    with pytest.raises(ValueError):
        archive(tmp_path, source, digest, evidence)


def test_conflict_and_tampering_are_detected(tmp_path):
    source, digest, evidence = setup_asset(tmp_path)
    target = tmp_path / 'rejected/images/scenes/S01' / ('asset-' + digest[:12] + '.png')
    target.parent.mkdir(parents=True)
    target.write_bytes(b'different')
    record = archive(tmp_path, source, digest, evidence)
    assert (tmp_path / record['archived_path']) != target
    assert target.read_bytes() == b'different'
    (tmp_path / record['archived_path']).write_bytes(b'tampered')
    with pytest.raises(ValueError):
        resolve_rejected_history(tmp_path, source, digest)


def test_index_failure_rolls_back_source(tmp_path, monkeypatch):
    source, digest, evidence = setup_asset(tmp_path)
    import lib.rejected_assets as mod
    def fail(*args, **kwargs):
        raise OSError('simulated index failure')
    monkeypatch.setattr(mod, '_write_index', fail)
    with pytest.raises(OSError):
        archive(tmp_path, source, digest, evidence)
    assert (tmp_path / source).read_bytes() == b'image bytes'
    assert not (tmp_path / 'rejected/index.json').exists()


def test_ambiguous_index_is_rejected(tmp_path):
    source, digest, evidence = setup_asset(tmp_path)
    record = archive(tmp_path, source, digest, evidence)
    index = tmp_path / 'rejected/index.json'
    index.write_text(json.dumps({'entries': [record, record]}))
    with pytest.raises(ValueError):
        resolve_rejected_history(tmp_path, source, digest)


def test_rejected_evidence_cannot_move_approved_inventory(tmp_path):
    source, digest, evidence = setup_asset(tmp_path)
    checkpoint = {'artifacts': {'short_drama_reference_assets': {'scene_images': [{'path': source, 'sha256': digest, 'approved': True, 'status': 'approved'}]}}}
    (tmp_path / 'checkpoint_visual_design.json').write_text(json.dumps(checkpoint))
    with pytest.raises(ValueError):
        archive(tmp_path, source, digest, evidence)
    assert (tmp_path / source).exists()


def test_concurrent_destination_creation_is_never_deleted(tmp_path, monkeypatch):
    source, digest, evidence = setup_asset(tmp_path)
    destination = tmp_path / 'rejected/images/scenes/S01' / ('asset-' + digest[:12] + '.png')
    original_open = Path.open
    def competing_open(path, mode='r', *args, **kwargs):
        if path == destination and mode == 'xb':
            destination.write_bytes(b'other writer')
            raise FileExistsError('competing destination')
        return original_open(path, mode, *args, **kwargs)
    monkeypatch.setattr(Path, 'open', competing_open)
    with pytest.raises(FileExistsError):
        archive(tmp_path, source, digest, evidence)
    assert destination.read_bytes() == b'other writer'
    assert (tmp_path / source).read_bytes() == b'image bytes'
