import hashlib
import json
import pytest
from lib.checkpoint import CheckpointValidationError, _enforce_visual_design_script_art


def test_gate_rejects_missing_changed_and_failing_evidence(tmp_path):
    project=tmp_path/'film';project.mkdir()
    script={'source':'剧','episodes':[{'ep':1,'scenes':[{'sceneId':'S01','props':[],'flow':[]}]}]}
    art={'source':'剧','scenes':[{'id':'S01','lighting':[]}],'props':[]}
    (project/'checkpoint_drama_script.json').write_text(json.dumps({'stage':'drama_script','status':'completed','human_approved':True,'artifacts':{'short_drama_script':script}}))
    with pytest.raises(CheckpointValidationError):
        _enforce_visual_design_script_art(project,art,{})
    from lib.checkpoint import _script_art_report
    report=_script_art_report(script,art)
    f=project/'review.json';f.write_text(json.dumps(report))
    ref={'review_artifacts':{'quality_checks':{'path':'review.json','sha256':hashlib.sha256(f.read_bytes()).hexdigest()}}}
    _enforce_visual_design_script_art(project,art,ref)
    checkpoint=project/'checkpoint_drama_script.json'
    changed=json.loads(checkpoint.read_text());changed['artifacts']['short_drama_script']['source']='另一版本';checkpoint.write_text(json.dumps(changed))
    with pytest.raises(CheckpointValidationError):
        _enforce_visual_design_script_art(project,art,ref)
    changed['artifacts']['short_drama_script']=script;checkpoint.write_text(json.dumps(changed))
    with pytest.raises(CheckpointValidationError):
        _enforce_visual_design_script_art(project,{**art,'scenes':[]},ref)
    f.write_text('{}')
    with pytest.raises(CheckpointValidationError):
        _enforce_visual_design_script_art(project,art,ref)
