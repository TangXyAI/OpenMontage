from pathlib import Path
from types import SimpleNamespace

from tools.enhancement.codeformer_video import CodeFormerVideo


def test_codeformer_video_invokes_official_cli_with_conservative_settings(tmp_path, monkeypatch):
    root = tmp_path / 'CodeFormer'
    (root / 'weights/CodeFormer').mkdir(parents=True)
    (root / 'weights/facelib').mkdir(parents=True)
    for name in ('weights/CodeFormer/codeformer.pth', 'weights/facelib/detection_Resnet50_Final.pth', 'weights/facelib/parsing_parsenet.pth', 'inference_codeformer.py'):
        (root / name).write_bytes(b'x')
    python = tmp_path / 'python.exe'
    python.write_bytes(b'x')
    deps = tmp_path / 'deps'
    deps.mkdir()
    source = tmp_path / 'source.mp4'
    source.write_bytes(b'video')
    output = tmp_path / 'results'
    captured = []
    def run(args, **kwargs):
        captured.append((args, kwargs))
        (output / 'source.mp4').write_bytes(b'restored')
        return SimpleNamespace(returncode=0, stdout='\tdetect 1 faces\n', stderr='')
    monkeypatch.setattr('tools.enhancement.codeformer_video.subprocess.run', run)
    result = CodeFormerVideo().execute({'input_path':str(source),'output_dir':str(output),'project_dir':str(tmp_path),
        'codeformer_root':str(root),'python_path':str(python),'dependency_path':str(deps),'fidelity':0.7})
    assert result.success, result.error
    args, opts = captured[0]
    assert args[args.index('-w')+1] == '0.7'
    assert args[args.index('-s')+1] == '1'
    assert '--only_center_face' in args and '--bg_upsampler' not in args
    assert opts['cwd'] == str(root) and opts.get('shell') is None
    assert result.data['frames_with_faces'] == 1


def test_codeformer_rejects_invalid_fidelity(tmp_path):
    result = CodeFormerVideo().execute({'input_path':'unused.mp4','output_dir':str(tmp_path / 'out'),
        'project_dir':str(tmp_path),'fidelity':1.1})
    assert not result.success and 'fidelity' in result.error.lower()
