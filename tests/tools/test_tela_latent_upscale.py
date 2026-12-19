from pathlib import Path
from types import SimpleNamespace

import pytest

from lib.h3_prompt_review import generation_context_sha256
from tools.video.tela_video import DEFAULT_CHECKPOINT, TelaVideo


@pytest.fixture
def env(tmp_path, monkeypatch):
    exe = tmp_path / 'tela.exe'
    exe.touch()
    model_root = tmp_path / 'models'
    for folder in ('diffusion_models', 'latent_upscale_models', 'loras'):
        (model_root / folder).mkdir(parents=True)
    (model_root / 'diffusion_models' / DEFAULT_CHECKPOINT).touch()
    (model_root / 'loras' / 'pi_h3_1_5_4step_dwd_adapter_int8_convrot.safetensors').touch()
    for filename in ('minimax_h3_latent_upscaler_3d_conv_v1_bf16.safetensors', 'h3_upscaler_lms_v0.1.safetensors'):
        (model_root / 'latent_upscale_models' / filename).write_bytes(filename.encode())
    monkeypatch.setenv('OPENMONTAGE_TELA_EXECUTABLE', str(exe))
    monkeypatch.setenv('TELA_MODELS', str(model_root))
    monkeypatch.setenv('COMFYUI_MODELS', 'off')
    monkeypatch.setattr('tools.video.tela_video.h3_tool_review_errors', lambda *args: [])
    return tmp_path, model_root


@pytest.mark.parametrize('model,filename', [
    ('3d_conv_v1', 'minimax_h3_latent_upscaler_3d_conv_v1_bf16.safetensors'),
    ('lms_v01', 'h3_upscaler_lms_v0.1.safetensors'),
])
def test_pi_split_uses_selected_local_weight_and_exact_geometry(env, monkeypatch, model, filename):
    root, models = env
    out = root / 'out.mp4'
    captured = []
    def run(args, **kwargs):
        captured.append(args)
        out.write_bytes(b'video')
        return SimpleNamespace(returncode=0, stdout='', stderr='[tela:latent_upscaler] stage 1/2\n')
    monkeypatch.setattr('tools.video.tela_video.subprocess.run', run)
    monkeypatch.setattr('tools.video.tela_video._video_info', lambda path: {'width':1920,'height':1088,'frames':124,'fps':24.0})
    result = TelaVideo().execute({'prompt':'test','operation':'text_to_video','checkpoint_name':DEFAULT_CHECKPOINT,
        'tela_mode':'pi_h3_1_5_dwd','num_inference_steps':4,'width':960,'height':544,'num_frames':124,
        'latent_upscale':{'model':model,'mode':'split','stage1_steps':3,'stage2_steps':1,'target_width':1920,'target_height':1088},
        'output_path':str(out)})
    assert result.success, result.error
    args = captured[0]
    assert args[args.index('--latent-upscaler') + 1] == str(models / 'latent_upscale_models' / filename) + ':3+1:size=1920x1088'
    assert result.data['latent_upscale']['model'] == model
    assert result.data['latent_upscale']['target_width'] == 1920
    assert '[tela:latent_upscaler] stage 1/2' in result.data['latent_runtime_evidence']


@pytest.mark.parametrize('change,fragment', [
    ({'stage1_steps':2,'stage2_steps':1}, 'steps'),
    ({'target_width':1919}, '32'),
    ({'model':'missing.safetensors'}, 'not found'),
    ({'mode':'upscale_only'}, 'dwd'),
])
def test_invalid_or_incompatible_latent_configuration_fails_before_launch(env, monkeypatch, change, fragment):
    root, _ = env
    monkeypatch.setattr('tools.video.tela_video.subprocess.run', lambda *a, **k: pytest.fail('must not launch'))
    spec={'model':'3d_conv_v1','mode':'split','stage1_steps':3,'stage2_steps':1,'target_width':1920,'target_height':1088}
    spec.update(change)
    result = TelaVideo().execute({'prompt':'test','operation':'text_to_video','checkpoint_name':DEFAULT_CHECKPOINT,'tela_mode':'pi_h3_1_5_dwd',
        'num_inference_steps':4,'width':960,'height':544,'num_frames':124,'latent_upscale':spec,'output_path':str(root/'out.mp4')})
    assert not result.success and fragment in result.error.lower()


def test_review_is_bound_to_selected_latent_model_and_split():
    inputs={'num_frames':124,'latent_upscale':{'model':'3d_conv_v1','mode':'split','stage1_steps':3,'stage2_steps':1,'target_width':1920,'target_height':1088}}
    old = generation_context_sha256(inputs)
    changed = {**inputs, 'latent_upscale':{**inputs['latent_upscale'], 'model':'lms_v01'}}
    assert generation_context_sha256(changed) != old


@pytest.mark.parametrize('spec,expected', [
    ({'model':'3d_conv_v1','mode':'refine','denoise':0.45,'target_width':1920,'target_height':1088}, ':denoise=0.45:size=1920x1088'),
    ({'model':'lms_v01','mode':'upscale_only','target_width':1920,'target_height':1088}, ':size=1920x1088'),
])
def test_standard_modes_build_correct_flags(env, monkeypatch, spec, expected):
    root, _ = env
    out = root / 'out.mp4'
    captured = []
    def run(args, **kwargs):
        captured.append(args)
        out.write_bytes(b'video')
        return SimpleNamespace(returncode=0, stdout='', stderr='')
    monkeypatch.setattr('tools.video.tela_video.subprocess.run', run)
    monkeypatch.setattr('tools.video.tela_video._video_info', lambda path: {'width':1920,'height':1088,'frames':124,'fps':24.0})
    result = TelaVideo().execute({'prompt':'test','operation':'text_to_video','num_inference_steps':8,
        'width':960,'height':544,'num_frames':124,'latent_upscale':spec,'output_path':str(out)})
    assert result.success, result.error
    assert captured[0][captured[0].index('--latent-upscaler') + 1].endswith(expected)


def test_invalid_base_geometry_is_reported_without_launch(env, monkeypatch):
    root, _ = env
    monkeypatch.setattr('tools.video.tela_video.subprocess.run', lambda *a, **k: pytest.fail('must not launch'))
    result = TelaVideo().execute({'prompt':'test','num_inference_steps':4,'width':'invalid','height':544,'num_frames':124,
        'latent_upscale':{'model':'3d_conv_v1','mode':'split','stage1_steps':3,'stage2_steps':1,'target_width':1920,'target_height':1088},
        'output_path':str(root/'out.mp4')})
    assert not result.success and 'width' in result.error.lower()


def test_wrong_output_geometry_is_failure(env, monkeypatch):
    root, _ = env
    out = root / 'out.mp4'
    def run(args, **kwargs):
        out.write_bytes(b'video')
        return SimpleNamespace(returncode=0, stdout='', stderr='')
    monkeypatch.setattr('tools.video.tela_video.subprocess.run', run)
    monkeypatch.setattr('tools.video.tela_video._video_info', lambda path: {'width':960,'height':544,'frames':124,'fps':24.0})
    result = TelaVideo().execute({'prompt':'test','num_inference_steps':4,'width':960,'height':544,'num_frames':124,
        'latent_upscale':{'model':'3d_conv_v1','mode':'split','stage1_steps':3,'stage2_steps':1,'target_width':1920,'target_height':1088},
        'output_path':str(out)})
    assert not result.success and 'output' in result.error.lower()


def test_stale_review_cannot_switch_latent_weight(env, monkeypatch):
    from tests.h3_prompt_review_test_helpers import reviewed_h3_inputs
    from lib.h3_prompt_review import h3_tool_review_errors
    root, _ = env
    monkeypatch.setattr('tools.video.tela_video.h3_tool_review_errors', h3_tool_review_errors)
    inputs=reviewed_h3_inputs({'prompt':'A calm portrait.', 'operation':'text_to_video', 'num_inference_steps':4,
        'width':960,'height':544,'num_frames':124,'output_path':str(root/'out.mp4'),
        'latent_upscale':{'model':'3d_conv_v1','mode':'split','stage1_steps':3,'stage2_steps':1,'target_width':1920,'target_height':1088}})
    changed={**inputs,'latent_upscale':{**inputs['latent_upscale'],'model':'lms_v01'}}
    monkeypatch.setattr('tools.video.tela_video.subprocess.run', lambda *a, **k: pytest.fail('must not launch with a stale review'))
    result=TelaVideo().execute(changed)
    assert not result.success and 'review' in result.error.lower()


def test_refvsr_specialized_model_is_not_misrepresented_as_split(env, monkeypatch):
    root, models = env
    (models/'latent_upscale_models'/'taomate_refvsr_upsampler.safetensors').touch()
    monkeypatch.setattr('tools.video.tela_video.subprocess.run', lambda *a, **k: pytest.fail('must not launch'))
    result=TelaVideo().execute({'prompt':'test','num_inference_steps':4,'width':960,'height':544,'num_frames':124,
        'latent_upscale':{'model':'taomate_refvsr_upsampler.safetensors','mode':'split','stage1_steps':3,'stage2_steps':1,'target_width':1920,'target_height':1088},
        'output_path':str(root/'out.mp4')})
    assert not result.success and 'refvsr' in result.error.lower()


def test_selector_does_not_route_latent_request_to_unsupported_provider():
    from tools.video.ltx_video_local import LTXVideoLocal
    from tools.video.video_selector import VideoSelector
    selector = VideoSelector()
    candidates = selector._filter_candidates({'operation':'text_to_video','latent_upscale':{'model':'3d_conv_v1'}},
                                              [TelaVideo(), LTXVideoLocal()])
    assert [item.name for item in candidates] == ['tela_video']
    assert 'latent_upscale' in selector.input_schema['properties']
