import importlib
import shutil
import subprocess
from pathlib import Path
from types import SimpleNamespace

import pytest


def _module():
    try:
        return importlib.import_module('tools.enhancement.tela_relayvsr')
    except ModuleNotFoundError as exc:
        if exc.name == 'tools.enhancement.tela_relayvsr': return None
        raise


@pytest.fixture
def relay_env(tmp_path, monkeypatch):
    if not shutil.which('ffmpeg') or not shutil.which('ffprobe'):
        pytest.skip('FFmpeg and ffprobe required')
    project = tmp_path / 'project with spaces'
    project.mkdir()
    source = project / 'source clip.mp4'
    subprocess.run(['ffmpeg','-hide_banner','-loglevel','error','-y','-f','lavfi','-i','color=blue:s=64x32:r=24:d=1',
                    '-f','lavfi','-i','sine=frequency=440:sample_rate=32000:duration=1',
                    '-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac',str(source)],check=True)
    root=tmp_path/'models'
    (root/'diffusion_models').mkdir(parents=True)
    (root/'vae').mkdir()
    (root/'diffusion_models'/'relayvsr_x2_lightx2v_int8_convrot.safetensors').write_bytes(b'model')
    (root/'vae'/'relayvsr_flash_vae_x2_fp32.safetensors').write_bytes(b'vae')
    exe=tmp_path/'tela.exe';exe.touch()
    monkeypatch.setenv('OPENMONTAGE_TELA_EXECUTABLE',str(exe))
    monkeypatch.setenv('TELA_MODELS',str(root))
    monkeypatch.setenv('COMFYUI_MODELS','off')
    return project,source


def test_relayvsr_outputs_exact_2x_and_original_audio(relay_env, monkeypatch):
    mod=_module()
    assert mod is not None, 'tela_relayvsr tool must exist'
    project,source=relay_env
    output=project/'output clip.mp4'
    captured=[]
    def fake_tela(args, timeout):
        captured.append(args)
        raw=Path(args[args.index('-o')+1])
        subprocess.run(['ffmpeg','-hide_banner','-loglevel','error','-y','-i',str(source),
                        '-vf','scale=128:64','-c:v','libx264','-an',str(raw)],check=True)
        return SimpleNamespace(returncode=0,stdout='',stderr='')
    monkeypatch.setattr(mod,'_run_tela',fake_tela,raising=False)
    result=mod.TelaRelayVSR().execute({'input_path':str(source),'output_path':str(output),'project_dir':str(project)})
    assert result.success, result.error
    assert captured[0][captured[0].index('-i')+1]==str(source)
    assert captured[0][captured[0].index('--upscaler')+1]=='relayvsr:x2'
    assert result.data['source_audio_sha256']==result.data['output_audio_sha256']
    assert result.data['width']==128 and result.data['height']==64 and result.data['frames']==24


def test_relayvsr_rejects_existing_output_and_source_overlap(relay_env, monkeypatch):
    mod=_module();assert mod is not None, 'tela_relayvsr tool must exist'
    project,source=relay_env
    existing=project/'existing.mp4';existing.write_bytes(b'unchanged')
    monkeypatch.setattr(mod,'_run_tela',lambda *a,**k: pytest.fail('must not launch'),raising=False)
    for output in (source,existing):
        result=mod.TelaRelayVSR().execute({'input_path':str(source),'output_path':str(output),'project_dir':str(project)})
        assert not result.success
    assert existing.read_bytes()==b'unchanged'


def test_relayvsr_rejects_wrong_geometry(relay_env, monkeypatch):
    mod=_module();assert mod is not None, 'tela_relayvsr tool must exist'
    project,source=relay_env
    def fake_tela(args, timeout):
        shutil.copyfile(source,Path(args[args.index('-o')+1]))
        return SimpleNamespace(returncode=0,stdout='',stderr='')
    monkeypatch.setattr(mod,'_run_tela',fake_tela,raising=False)
    result=mod.TelaRelayVSR().execute({'input_path':str(source),'output_path':str(project/'out.mp4'),'project_dir':str(project)})
    assert not result.success and ('geometry' in result.error.lower() or 'size' in result.error.lower())


def test_relayvsr_reports_tela_failure(relay_env, monkeypatch):
    mod=_module();assert mod is not None, 'tela_relayvsr tool must exist'
    project,source=relay_env
    monkeypatch.setattr(mod,'_run_tela',lambda *a,**k: SimpleNamespace(returncode=1,stdout='',stderr='missing VAE'),raising=False)
    result=mod.TelaRelayVSR().execute({'input_path':str(source),'output_path':str(project/'out.mp4'),'project_dir':str(project)})
    assert not result.success and 'missing VAE' in result.error


def test_relayvsr_rejects_silent_source(relay_env, monkeypatch):
    mod=_module();assert mod is not None, 'tela_relayvsr tool must exist'
    project,source=relay_env
    silent=project/'silent.mp4'
    subprocess.run(['ffmpeg','-hide_banner','-loglevel','error','-y','-i',str(source),'-c:v','copy','-an',str(silent)],check=True)
    monkeypatch.setattr(mod,'_run_tela',lambda *a,**k: pytest.fail('must not launch'),raising=False)
    result=mod.TelaRelayVSR().execute({'input_path':str(silent),'output_path':str(project/'out.mp4'),'project_dir':str(project)})
    assert not result.success and 'audio' in result.error.lower()


def test_relayvsr_rejects_missing_models_and_outside_output(relay_env, monkeypatch):
    mod=_module();assert mod is not None
    project,source=relay_env
    monkeypatch.setattr(mod,'_run_tela',lambda *a,**k: pytest.fail('must not launch'))
    result=mod.TelaRelayVSR().execute({'input_path':str(source),'output_path':str(project.parent/'outside.mp4'),'project_dir':str(project)})
    assert not result.success and 'inside' in result.error.lower()
    monkeypatch.setattr(mod,'_relay_files',lambda:(None,None))
    result=mod.TelaRelayVSR().execute({'input_path':str(source),'output_path':str(project/'out.mp4'),'project_dir':str(project)})
    assert not result.success and 'prerequisites' in result.error.lower()


def test_relayvsr_rejects_nonempty_but_short_output(relay_env, monkeypatch):
    mod=_module();assert mod is not None
    project,source=relay_env
    def fake_tela(args, timeout):
        raw=Path(args[args.index('-o')+1])
        subprocess.run(['ffmpeg','-hide_banner','-loglevel','error','-y','-i',str(source),'-t','0.5',
                        '-vf','scale=128:64','-c:v','libx264','-an',str(raw)],check=True)
        return SimpleNamespace(returncode=0,stdout='',stderr='')
    monkeypatch.setattr(mod,'_run_tela',fake_tela)
    result=mod.TelaRelayVSR().execute({'input_path':str(source),'output_path':str(project/'out.mp4'),'project_dir':str(project)})
    assert not result.success and 'frame' in result.error.lower()


def test_relayvsr_rejects_audio_hash_mismatch(relay_env, monkeypatch):
    mod=_module();assert mod is not None
    project,source=relay_env
    def fake_tela(args, timeout):
        raw=Path(args[args.index('-o')+1])
        subprocess.run(['ffmpeg','-hide_banner','-loglevel','error','-y','-i',str(source),
                        '-vf','scale=128:64','-c:v','libx264','-an',str(raw)],check=True)
        return SimpleNamespace(returncode=0,stdout='',stderr='')
    monkeypatch.setattr(mod,'_run_tela',fake_tela)
    monkeypatch.setattr(mod,'_audio_hash',lambda path: 'source' if path == source else 'different')
    result=mod.TelaRelayVSR().execute({'input_path':str(source),'output_path':str(project/'out.mp4'),'project_dir':str(project)})
    assert not result.success and 'audio' in result.error.lower()
