from pathlib import Path
from types import SimpleNamespace

import pytest

from tools.video.tela_video import DEFAULT_CHECKPOINT, TelaVideo
from lib.h3_prompt_review import reference_context_sha256


@pytest.fixture
def setup_tela(tmp_path, monkeypatch):
    exe = tmp_path / 'tela.exe'
    exe.touch()
    models = tmp_path / 'models'
    (models / 'diffusion_models').mkdir(parents=True)
    (models / 'diffusion_models' / DEFAULT_CHECKPOINT).touch()
    monkeypatch.setenv('OPENMONTAGE_TELA_EXECUTABLE', str(exe))
    monkeypatch.setenv('TELA_MODELS', str(models))
    monkeypatch.setenv('COMFYUI_MODELS', 'off')
    return tmp_path, models


def test_mixed_references_and_checkpoint(setup_tela, monkeypatch):
    root, models = setup_tela
    other = models / 'diffusion_models' / 'other.safetensors'
    other.touch()
    refs = [root / name for name in ('face image.png', 'motion.mp4', 'voice.wav', 'person.safetensors')]
    for p in refs: p.touch()
    output = root / 'result.mp4'
    calls = []
    def run(args, **kwargs):
        calls.append(args)
        output.write_bytes(b'video')
        return SimpleNamespace(returncode=0, stdout='', stderr='')
    monkeypatch.setattr('tools.video.tela_video.subprocess.run', run)
    monkeypatch.setattr('tools.video.tela_video._video_has_audio', lambda path: True)
    monkeypatch.setattr('tools.video.tela_video.h3_tool_review_errors', lambda *args: [])
    result = TelaVideo().execute({'prompt': 'test', 'operation': 'reference_to_video',
        'checkpoint_name': other.name, 'reference_image_paths': [str(refs[0])],
        'reference_video_paths': [str(refs[1])], 'reference_audio_paths': [str(refs[2])],
        'refmod_paths': [str(refs[3])], 'refmod_labels': ['<Picture 2>'], 'tela_mixed_references': True,
        'reference_video_has_audio': [True], 'num_frames': 73, 'output_path': str(output)})
    assert result.success, result.error
    assert result.model == other.name
    args = calls[0]
    assert [args[i + 1] for i, x in enumerate(args) if x == '--ref'] == list(map(str, refs[:3]))
    assert args[args.index('--refmod') + 1] == str(refs[3])
    assert args[args.index('--checkpoint') + 1] == str(other)


def test_review_is_required(setup_tela):
    root, _ = setup_tela
    result = TelaVideo().execute({'prompt': 'test', 'num_frames': 73, 'output_path': str(root / 'out.mp4')})
    assert not result.success and 'review' in result.error.lower()


def test_missing_model_and_output(setup_tela, monkeypatch):
    root, _ = setup_tela
    monkeypatch.setattr('tools.video.tela_video.h3_tool_review_errors', lambda *args: [])
    missing = TelaVideo().execute({'prompt': 'test', 'checkpoint_name': 'missing.safetensors', 'num_frames': 73, 'output_path': str(root / 'out.mp4')})
    assert not missing.success and 'checkpoint' in missing.error.lower()
    monkeypatch.setattr('tools.video.tela_video.subprocess.run', lambda *a, **k: SimpleNamespace(returncode=0, stdout='', stderr=''))
    result = TelaVideo().execute({'prompt': 'test', 'num_frames': 73, 'output_path': str(root / 'out.mp4')})
    assert not result.success and 'output' in result.error.lower()


def test_refmod_creation(setup_tela, monkeypatch):
    root, _ = setup_tela
    ref, out = root / 'image.png', root / 'refmod.safetensors'
    ref.touch()
    def run(args, **kwargs):
        assert args[1] == 'refmod'
        out.write_bytes(b'refmod')
        return SimpleNamespace(returncode=0, stdout='', stderr='')
    monkeypatch.setattr('tools.video.tela_video.subprocess.run', run)
    result = TelaVideo().execute({'operation': 'create_refmod', 'reference_image_paths': [str(ref)], 'output_path': str(out)})
    assert result.success, result.error


def test_reference_hash_changes_with_each_local_input(tmp_path):
    for key in ('reference_image_paths', 'reference_video_paths', 'reference_audio_paths', 'refmod_paths'):
        path = tmp_path / key
        path.write_bytes(b'first')
        before = reference_context_sha256({key: [str(path)]})
        path.write_bytes(b'second')
        assert reference_context_sha256({key: [str(path)]}) != before


def test_selector_routes_tela_exactly(setup_tela, monkeypatch):
    from tools.video.video_selector import VideoSelector
    tool = TelaVideo()
    monkeypatch.setattr(VideoSelector, '_providers', lambda self: [tool])
    monkeypatch.setattr(tool, 'execute', lambda inputs: __import__('tools.base_tool', fromlist=['ToolResult']).ToolResult(success=True, data={'checkpoint': inputs['checkpoint_name']}))
    result = VideoSelector().execute({'preferred_tool': 'tela_video', 'operation': 'reference_to_video', 'prompt': 'test', 'checkpoint_name': 'custom.safetensors'})
    assert result.success
    assert result.data['selected_tool'] == 'tela_video'
    assert result.data['checkpoint'] == 'custom.safetensors'


def test_existing_output_and_failed_process(setup_tela, monkeypatch):
    root, _ = setup_tela
    monkeypatch.setattr('tools.video.tela_video.h3_tool_review_errors', lambda *args: [])
    target = root / 'out.mp4'
    target.write_bytes(b'old')
    inputs = {'prompt': 'test', 'num_frames': 73, 'output_path': str(target)}
    assert 'exists' in TelaVideo().execute(inputs).error
    assert target.read_bytes() == b'old'
    target.unlink()
    monkeypatch.setattr('tools.video.tela_video.subprocess.run', lambda *a, **k: SimpleNamespace(returncode=1, stdout='', stderr='missing video vae'))
    assert 'missing video vae' in TelaVideo().execute(inputs).error


def test_valid_review_allows_generation_and_rejects_changed_reference(setup_tela, monkeypatch):
    from tests.h3_prompt_review_test_helpers import reviewed_h3_inputs
    root, _ = setup_tela
    ref = root / 'face.png'
    ref.write_bytes(b'first')
    inputs = reviewed_h3_inputs({'prompt': 'A person walks.', 'operation': 'reference_to_video',
        'num_frames': 73, 'reference_image_paths': [str(ref)], 'output_path': str(root / 'out.mp4')})
    def run(args, **kwargs):
        Path(inputs['output_path']).write_bytes(b'video')
        return SimpleNamespace(returncode=0, stdout='', stderr='')
    monkeypatch.setattr('tools.video.tela_video.subprocess.run', run)
    ref.write_bytes(b'changed')
    assert not TelaVideo().execute(inputs).success
    ref.write_bytes(b'first')
    assert TelaVideo().execute(inputs).success


def test_reject_unaligned_frames(setup_tela):
    root, _ = setup_tela
    result = TelaVideo().execute({'prompt': 'test', 'num_frames': 72, 'output_path': str(root / 'out.mp4')})
    assert not result.success and '17k' in result.error


def test_prompt_file_indirection_is_rejected(setup_tela, monkeypatch):
    root, _ = setup_tela
    monkeypatch.setattr('tools.video.tela_video.h3_tool_review_errors', lambda *args: [])
    result = TelaVideo().execute({'prompt': '@unreviewed.txt', 'num_frames': 73, 'output_path': str(root / 'out.mp4')})
    assert not result.success and 'prompt' in result.error.lower()


def test_refmod_requires_review_labels(setup_tela, monkeypatch):
    root, _ = setup_tela
    ref = root / 'character.safetensors'
    ref.write_bytes(b'refmod')
    monkeypatch.setattr('tools.video.tela_video.h3_tool_review_errors', lambda *args: [])
    result = TelaVideo().execute({'prompt': 'test', 'num_frames': 73, 'refmod_paths': [str(ref)], 'output_path': str(root / 'out.mp4')})
    assert not result.success and 'label' in result.error.lower()


def test_video_audio_is_reviewed_and_must_match(setup_tela, monkeypatch):
    from lib.h3_prompt_review import _expected_labels
    root, _ = setup_tela
    video = root / 'clip.mp4'
    video.write_bytes(b'video')
    inputs = {'prompt': 'test', 'operation': 'reference_to_video', 'num_frames': 73,
              'reference_video_paths': [str(video)], 'reference_video_has_audio': [True],
              'output_path': str(root / 'out.mp4')}
    assert _expected_labels(inputs) == ['<Video 1>', '<Audio 1>']
    monkeypatch.setattr('tools.video.tela_video._video_has_audio', lambda path: False)
    assert 'declaration' in TelaVideo().execute(inputs).error


def test_external_checkpoint_can_be_selected(setup_tela, monkeypatch):
    from tools.base_tool import ToolStatus
    from tools.video.video_selector import VideoSelector
    root, _ = setup_tela
    external = root / 'custom.safetensors'
    external.write_bytes(b'model')
    tool = TelaVideo()
    monkeypatch.setattr(tool, 'get_status', lambda: ToolStatus.UNAVAILABLE)
    assert VideoSelector()._tool_selectable(tool, {'checkpoint_name': str(external)})


def test_project_refmod_hash_is_checked(setup_tela, monkeypatch):
    import hashlib
    root, _ = setup_tela
    ref = root / 'assets' / 'refmods' / 'face.safetensors'
    ref.parent.mkdir(parents=True)
    ref.write_bytes(b'expected')
    asset = {'project_path': 'assets/refmods/face.safetensors', 'refmod_sha256': hashlib.sha256(b'expected').hexdigest(), 'prompt_label': '<Picture 1>'}
    inputs = {'prompt': 'test', 'operation': 'reference_to_video', 'num_frames': 73,
              'project_dir': str(root), 'refmod_assets': [asset], 'output_path': str(root / 'out.mp4')}
    ref.write_bytes(b'changed')
    assert 'hash mismatch' in TelaVideo().execute(inputs).error


def test_refmod_and_raw_reference_labels_are_combined():
    from lib.h3_prompt_review import _expected_labels
    inputs = {'operation': 'reference_to_video', 'reference_image_paths': ['face.png'],
              'refmod_paths': ['body.safetensors'], 'refmod_labels': ['<Picture 2>'],
              'tela_mixed_references': True}
    assert set(_expected_labels(inputs)) == {'<Picture 1>', '<Picture 2>'}


def test_pi_h3_uses_fl2va_first_frame_and_dwd_adapter(setup_tela, monkeypatch):
    root, models = setup_tela
    checkpoint = models / 'diffusion_models' / 'minimax_h3_fl2va_pruned_int8_convrot.safetensors'
    checkpoint.touch()
    adapter = models / 'loras' / 'pi_h3_1_5_4step_dwd_adapter_int8_convrot.safetensors'
    adapter.parent.mkdir()
    adapter.touch()
    ref = root / 'first frame.png'
    ref.touch()
    output = root / 'pi.mp4'
    calls = []
    def run(args, **kwargs):
        calls.append(args)
        output.write_bytes(b'video')
        return SimpleNamespace(returncode=0, stdout='', stderr='')
    monkeypatch.setattr('tools.video.tela_video.subprocess.run', run)
    monkeypatch.setattr('tools.video.tela_video.h3_tool_review_errors', lambda *args: [])
    result = TelaVideo().execute({'tela_mode': 'pi_h3_1_5_dwd', 'operation': 'image_to_video',
        'reference_image_path': str(ref), 'prompt': 'test', 'num_frames': 73, 'output_path': str(output)})
    assert result.success, result.error
    cmd = calls[0]
    assert cmd[cmd.index('--checkpoint') + 1] == str(checkpoint)
    assert cmd[cmd.index('--dwd-adapter') + 1] == str(adapter)
    assert cmd[cmd.index('--first-frame') + 1] == str(ref)
    assert cmd[cmd.index('--sampler') + 1] == 'piflow'
    assert cmd[cmd.index('--steps') + 1] == '4'
    assert '--ref' not in cmd


def test_pi_h3_rejects_incompatible_refs_and_missing_weights(setup_tela, monkeypatch):
    root, models = setup_tela
    monkeypatch.setattr('tools.video.tela_video.h3_tool_review_errors', lambda *args: [])
    inputs = {'tela_mode': 'pi_h3_1_5_dwd', 'operation': 'text_to_video', 'prompt': 'test', 'num_frames': 73, 'output_path': str(root / 'pi.mp4')}
    result = TelaVideo().execute(inputs)
    assert not result.success and 'checkpoint' in result.error.lower()
    (models / 'diffusion_models' / 'minimax_h3_fl2va_pruned_int8_convrot.safetensors').touch()
    result = TelaVideo().execute(inputs)
    assert not result.success and 'adapter' in result.error.lower()
    result = TelaVideo().execute({**inputs, 'operation': 'video_to_video_reference'})
    assert not result.success and ('operation' in result.error.lower() or 'reference' in result.error.lower())


def test_pi_h3_experimental_ref2va_uses_sulphur_and_refs(setup_tela, monkeypatch):
    root, models = setup_tela
    adapter = models / 'loras' / 'pi_h3_1_5_4step_dwd_adapter_int8_convrot.safetensors'
    adapter.parent.mkdir()
    adapter.touch()
    ref = root / 'portrait.png'
    ref.touch()
    out = root / 'pi-ref.mp4'
    calls = []
    def run(args, **kwargs):
        calls.append(args)
        out.write_bytes(b'video')
        return SimpleNamespace(returncode=0, stdout='', stderr='')
    monkeypatch.setattr('tools.video.tela_video.subprocess.run', run)
    monkeypatch.setattr('tools.video.tela_video.h3_tool_review_errors', lambda *args: [])
    result = TelaVideo().execute({'tela_mode': 'pi_h3_1_5_dwd', 'operation': 'reference_to_video',
        'reference_image_paths': [str(ref)], 'prompt': 'test', 'num_frames': 73, 'output_path': str(out)})
    assert result.success, result.error
    assert Path(calls[0][calls[0].index('--checkpoint') + 1]).name == DEFAULT_CHECKPOINT
    assert calls[0][calls[0].index('--ref') + 1] == str(ref)
    assert result.data['experimental'] is True


def test_pi_h3_mode_is_bound_to_review():
    from lib.h3_prompt_review import generation_context_sha256
    inputs = {'num_frames': 73, 'num_inference_steps': 4}
    assert generation_context_sha256(inputs) != generation_context_sha256({**inputs, 'tela_mode': 'pi_h3_1_5_dwd'})


def test_facefix_passes_mask_canvas_and_preserves_audio(setup_tela, monkeypatch):
    root, models = setup_tela
    adapter = models / 'loras' / 'pi_h3_1_5_4step_dwd_adapter_int8_convrot.safetensors'
    adapter.parent.mkdir()
    adapter.touch()
    canvas, mask, portrait = (root / 'source video.mp4', root / 'face mask.png', root / 'portrait.png')
    for path in (canvas, mask, portrait): path.touch()
    output = root / 'fixed.mp4'
    calls = []
    def run(args, **kwargs):
        calls.append(args)
        output.write_bytes(b'video')
        return SimpleNamespace(returncode=0, stdout='', stderr='')
    monkeypatch.setattr('tools.video.tela_video.subprocess.run', run)
    monkeypatch.setattr('tools.video.tela_video._video_info', lambda path: {'width': 1920, 'height': 1088, 'frames': 175, 'fps': 24.0})
    monkeypatch.setattr('tools.video.tela_video.h3_tool_review_errors', lambda *args: [])
    result = TelaVideo().execute({'operation': 'video_edit', 'tela_mode': 'pi_h3_1_5_dwd', 'facefix': True,
        'canvas_path': str(canvas), 'facefix_mask_path': str(mask), 'reference_image_path': str(portrait),
        'facefix_denoise': 0.65, 'num_frames': 175, 'prompt': 'test', 'output_path': str(output)})
    assert result.success, result.error
    cmd = calls[0]
    assert cmd[cmd.index('--canvas') + 1] == str(canvas)
    assert cmd[cmd.index('--mask') + 1] == str(mask) + ':feather=12'
    assert cmd[cmd.index('--audio') + 1] == str(canvas)
    assert '--facefix' in cmd and '--dwd-adapter' in cmd
    assert '--size' not in cmd


def test_facefix_review_binds_canvas_mask_and_strength(tmp_path):
    from lib.h3_prompt_review import generation_context_sha256
    canvas, mask = tmp_path / 'canvas.mp4', tmp_path / 'mask.png'
    canvas.write_bytes(b'video')
    mask.write_bytes(b'mask')
    inputs = {'canvas_path': str(canvas), 'facefix_mask_path': str(mask), 'facefix_denoise': .65, 'num_frames': 175}
    before = reference_context_sha256(inputs)
    mask.write_bytes(b'different')
    assert before != reference_context_sha256(inputs)
    assert generation_context_sha256(inputs) != generation_context_sha256({**inputs, 'facefix_denoise': .8})
