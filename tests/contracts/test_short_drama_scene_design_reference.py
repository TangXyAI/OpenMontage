import base64
import hashlib
import json
import subprocess
from pathlib import Path

from tools.graphics.image_selector import ImageSelector

ROOT = Path(__file__).resolve().parents[2]
REPORT = ROOT / 'skills/pipelines/short-drama/scripts/scene-design-report.mjs'

def test_scene_reference_requires_current_approved_design(tmp_path):
    def put(name, data):
        (tmp_path / name).write_bytes(data)
        return {'path': name, 'sha256': hashlib.sha256(data).hexdigest()}
    art = put('art.json', b'{"scenes":[{"id":"S01"}]}')
    project = put('scene.json', b'project')
    plan = put('plan.png', b'plan')
    view = put('view.png', b'view')
    def image(ref, data):
        return {**ref, 'sceneId': 'S01', 'dataUrl': 'data:image/png;base64,' + base64.b64encode(data).decode()}
    source = {'sceneId':'S01','sceneName':'场景','projectPath':project['path'],'projectSha256':project['sha256'],'artSha256':art['sha256'],'plan2d':image(plan,b'plan'),'view3d':image(view,b'view')}
    (tmp_path / 'input.json').write_text(json.dumps(source))
    subprocess.run(['node', str(REPORT), str(tmp_path / 'input.json'), str(tmp_path / 'report.html')], check=True)
    report = put('report.html', (tmp_path / 'report.html').read_bytes())
    record = {'sceneId':'S01','approved':True,'art':art,'project':project,'report':report,'plan2d':plan,'view3d':view}
    (tmp_path / 'review.json').write_text(json.dumps(record))
    selector = ImageSelector()
    request = {'prompt':'room','scene_design_project_root':str(tmp_path),'scene_design_review_path':str(tmp_path / 'review.json'),'scene_design_scene_id':'S01','preferred_tool':'chosen','generation_mode':'edit','image_path':str(tmp_path / 'view.png')}
    assert selector._validate_scene_design_reference(request) is None
    assert selector._validate_scene_design_reference({**request,'scene_design_scene_id':'S02'})
    assert selector._validate_scene_design_reference({**request,'image_path':str(tmp_path / 'plan.png'), 'preferred_tool':''})
    (tmp_path / 'view.png').write_bytes(b'changed')
    assert selector._validate_scene_design_reference(request)

def test_scene_reference_never_chooses_text_only_or_silent_stripping():
    class Provider:
        capability = 'image_generation'
        provider = 'test'
        supports = {'image_edit': True}
        def __init__(self, name, properties):
            self.name = name
            self.input_schema = {'properties': properties}
    text = Provider('text', {'prompt': {}, 'image_url': {}})
    image = Provider('image', {'image_path': {}})
    selector = ImageSelector()
    request = {'scene_design_scene_id':'S01','preferred_tool':'text','generation_mode':'edit','image_path':'view.png'}
    assert selector._filter_candidates(request, [text, image]) == []
    assert selector._filter_candidates({**request, 'preferred_tool':'image'}, [text, image]) == [image]
