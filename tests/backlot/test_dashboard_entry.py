import json

from backlot import __main__ as cli


def test_short_drama_opens_react_dashboard(tmp_path, monkeypatch):
    project=tmp_path/'drama';project.mkdir();(project/'project.json').write_text(json.dumps({'pipeline_type':'short-drama'}))
    monkeypatch.setattr(cli, '_projects_dir', lambda: tmp_path)
    monkeypatch.setattr(cli, '_server_alive', lambda port: True)
    monkeypatch.setattr(cli, '_dashboard_alive', lambda port: True)
    opened=[];monkeypatch.setattr(cli.webbrowser,'open',opened.append)
    assert cli.cmd_open('drama')==0
    assert opened==['http://127.0.0.1:5173/p/drama']


def test_regular_project_keeps_original_entry(tmp_path,monkeypatch):
    project=tmp_path/'film';project.mkdir();(project/'project.json').write_text(json.dumps({'pipeline_type':'cinematic'}))
    monkeypatch.setattr(cli, '_projects_dir', lambda: tmp_path)
    monkeypatch.setattr(cli, '_server_alive', lambda port: True)
    opened=[];monkeypatch.setattr(cli.webbrowser,'open',opened.append)
    assert cli.cmd_open('film')==0
    assert opened==['http://127.0.0.1:4750/p/film']


def test_legacy_checkpoint_without_marker_opens_dashboard(tmp_path,monkeypatch):
    project=tmp_path/'legacy';project.mkdir();(project/'checkpoint_idea.json').write_text(json.dumps({'pipeline_type':'short-drama'}))
    monkeypatch.setattr(cli,'_projects_dir',lambda:tmp_path)
    monkeypatch.setattr(cli,'_server_alive',lambda port:True)
    monkeypatch.setattr(cli,'_dashboard_alive',lambda port:True)
    opened=[];monkeypatch.setattr(cli.webbrowser,'open',opened.append)
    assert cli.cmd_open('legacy')==0
    assert opened==['http://127.0.0.1:5173/p/legacy']


def test_short_drama_does_not_silently_fall_back(tmp_path,monkeypatch,capsys):
    project=tmp_path/'drama';project.mkdir();(project/'project.json').write_text(json.dumps({'pipeline_type':'short-drama'}))
    monkeypatch.setattr(cli, '_projects_dir', lambda: tmp_path)
    monkeypatch.setattr(cli, '_server_alive', lambda port: True)
    monkeypatch.setattr(cli, '_dashboard_alive', lambda port: False)
    opened=[];monkeypatch.setattr(cli.webbrowser,'open',opened.append)
    assert cli.cmd_open('drama')==1
    assert not opened
    assert 'npm run dev' in capsys.readouterr().out
