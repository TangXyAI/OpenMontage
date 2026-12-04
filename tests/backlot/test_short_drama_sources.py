import json

import pytest

from backlot.state import load_board_state
from lib.short_drama_sources import save_sources


def test_save_sources_preserves_text_and_files_without_overwriting(tmp_path):
    project = tmp_path / 'project'
    project.mkdir()
    first = tmp_path / 'one' / '故事.pdf'
    second = tmp_path / 'two' / '故事.pdf'
    first.parent.mkdir()
    second.parent.mkdir()
    first.write_bytes(b'%PDF-1.4\x00first')
    second.write_bytes(b'%PDF-1.4\x00second')
    paths = save_sources(project, [first, second], '第一行\r\n第二行\n')
    assert len(set(paths)) == 3
    assert (project / paths[0]).read_bytes() == first.read_bytes()
    assert (project / paths[1]).read_bytes() == second.read_bytes()
    assert (project / paths[2]).read_bytes() == '第一行\r\n第二行\n'.encode()
    again = save_sources(project, [first], None)
    assert (project / again[0]).read_bytes() == first.read_bytes()
    assert (project / paths[1]).read_bytes() == second.read_bytes()


@pytest.mark.parametrize('name', ['原文.txt', '原文.doc', '原文.docx', '原文.pdf'])
def test_source_formats_are_copied_byte_for_byte(tmp_path, name):
    project = tmp_path / 'project'
    project.mkdir()
    source = tmp_path / name
    source.write_bytes(b'\x00\xffexample\r\n')
    [path] = save_sources(project, [source], None)
    assert (project / path).read_bytes() == source.read_bytes()


def test_source_directory_cannot_escape_through_symlink(tmp_path):
    project = tmp_path / 'project'
    project.mkdir()
    outside = tmp_path / 'outside'
    outside.mkdir()
    (project / 'artifacts').symlink_to(outside, target_is_directory=True)
    with pytest.raises(ValueError):
        save_sources(project, [], '原文')
    assert not (outside / 'sources').exists()


def test_idea_state_exposes_only_existing_project_files(tmp_path):
    project = tmp_path / 'drama'
    project.mkdir()
    (project / 'project.json').write_text(json.dumps({'pipeline_type': 'short-drama'}))
    (project / '故事.txt').write_text('故事', encoding='utf-8')
    outside = tmp_path / 'private.txt'
    outside.write_text('private')
    (project / 'link.txt').symlink_to(outside)
    brief = {'reference_material': ['故事.txt', 'missing.docx', '../private.txt', 'link.txt'],
             'metadata': {'short_drama': {'source_paths': ['故事.txt']}}}
    (project / 'checkpoint_idea.json').write_text(json.dumps({'stage': 'idea', 'status': 'awaiting_human',
                                                                'artifacts': {'brief': brief}}))
    stage = next(s for s in load_board_state(project)['stages'] if s['name'] == 'idea')
    files = stage['source_files']
    assert len(files) == 4
    assert files[0] == {'name': '故事.txt', 'path': '故事.txt', 'available': True}
    assert all(not f['available'] and 'path' not in f for f in files[1:])
