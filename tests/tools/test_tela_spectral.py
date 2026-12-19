from types import SimpleNamespace

import pytest

from tools.video.tela_video import DEFAULT_CHECKPOINT, TelaVideo
from lib.h3_prompt_review import h3_tool_review_errors
from tests.h3_prompt_review_test_helpers import reviewed_h3_inputs


@pytest.fixture
def spectral_env(tmp_path, monkeypatch):
    executable = tmp_path / 'tela.exe'
    executable.touch()
    root = tmp_path / 'models'
    (root / 'diffusion_models').mkdir(parents=True)
    (root / 'diffusion_models' / DEFAULT_CHECKPOINT).touch()
    monkeypatch.setenv('OPENMONTAGE_TELA_EXECUTABLE', str(executable))
    monkeypatch.setenv('TELA_MODELS', str(root))
    monkeypatch.setenv('COMFYUI_MODELS', 'off')
    monkeypatch.setattr('tools.video.tela_video._supports_spectral', lambda *args: True, raising=False)
    return tmp_path


@pytest.mark.parametrize('mode', ['off', 'on', 'speed'])
def test_spectral_reaches_tela_without_changing_default(spectral_env, monkeypatch, mode):
    output = spectral_env / 'video.mp4'
    captured = []
    def run(args, **kwargs):
        captured.append(args)
        output.write_bytes(b'video')
        return SimpleNamespace(returncode=0, stdout='', stderr='')
    monkeypatch.setattr('tools.video.tela_video.subprocess.run', run)
    inputs = reviewed_h3_inputs({'operation':'text_to_video','prompt':'A quiet studio portrait.',
        'num_frames':73,'spectral':mode,'output_path':str(output)})
    result = TelaVideo().execute(inputs)
    assert result.success, result.error
    command = captured[0]
    if mode == 'off': assert '--spectral' not in command
    else: assert command[command.index('--spectral') + 1] == mode
    assert result.data['spectral'] == mode


@pytest.mark.parametrize('extra', [
    {'spectral':'bad'},
    {'spectral':'on', 'latent_upscale':{}},
    {'spectral':'speed', 'operation':'video_edit', 'facefix':True},
])
def test_spectral_invalid_or_incompatible_never_launches(spectral_env, monkeypatch, extra):
    monkeypatch.setattr('tools.video.tela_video.subprocess.run', lambda *a, **k: pytest.fail('must not launch'))
    result = TelaVideo().execute({'operation':'text_to_video','prompt':'test','num_frames':73,
        'output_path':str(spectral_env/'video.mp4'),**extra})
    assert not result.success and 'spectral' in result.error.lower()


def test_old_tela_reports_spectral_unavailable(spectral_env, monkeypatch):
    monkeypatch.setattr('tools.video.tela_video._supports_spectral', lambda *args: False, raising=False)
    monkeypatch.setattr('tools.video.tela_video.subprocess.run', lambda *a, **k: pytest.fail('must not launch'))
    result = TelaVideo().execute({'operation':'text_to_video','prompt':'test','num_frames':73,
        'spectral':'on','output_path':str(spectral_env/'video.mp4')})
    assert not result.success and 'spectral' in result.error.lower()


def test_spectral_change_invalidates_real_review(spectral_env, monkeypatch):
    inputs = reviewed_h3_inputs({'operation':'text_to_video','prompt':'A quiet studio portrait.',
        'num_frames':73,'spectral':'off','output_path':str(spectral_env/'video.mp4')})
    changed = {**inputs, 'spectral':'on'}
    assert h3_tool_review_errors('tela_video', changed)
    monkeypatch.setattr('tools.video.tela_video.subprocess.run', lambda *a, **k: pytest.fail('must not launch'))
    assert not TelaVideo().execute(changed).success


def test_selector_rejects_provider_that_cannot_handle_spectral():
    from tools.video.video_selector import VideoSelector
    from tools.video.ltx_video_local import LTXVideoLocal
    selector = VideoSelector()
    candidates = selector._filter_candidates({'operation':'text_to_video','spectral':'on'}, [TelaVideo(), LTXVideoLocal()])
    assert [candidate.name for candidate in candidates] == ['tela_video']
    assert 'spectral' in selector.input_schema['properties']


def test_probe_distinguishes_spectral_on_from_speed(monkeypatch):
    from tools.video.tela_video import _supports_spectral
    monkeypatch.setattr('tools.video.tela_video.subprocess.run', lambda *args, **kwargs:
                        SimpleNamespace(returncode=0, stdout='--spectral [off|on|fixed]', stderr=''))
    assert _supports_spectral('tela.exe', 'on')
    assert not _supports_spectral('tela.exe', 'speed')
